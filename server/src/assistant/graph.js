import { StateGraph, START, END } from '@langchain/langgraph';
import { AssistantState } from './state.js';
import { classifyIntent } from './intent.js';
import { selectTools, searchTerm, overviewTerm } from './tools/index.js';
import { groundedAnswer } from './grounding.js';
import { classifyData, classifyError, STATUS } from './result.js';
import { readMemory, nextMemory } from './memory.js';
import { catalogueSection, catalogueTerm, hasNamedCatalogueTarget } from './catalogueQuestion.js';

/*
 * The central assistant graph (one invocation = one user turn):
 *
 *   START → classify ─┬─(smalltalk)────────────┐
 *                     └─(everything else)→ run_tools → respond → END
 *
 *  classify   which tour (named in the message > the page > this chat's last tour),
 *             intent (rules, then the model only if unsure), deterministic entities
 *  run_tools  picks tools per intent, runs them in parallel with a per-tool timeout,
 *             and emits structured `ui` blocks (cards) for the browser
 *  respond    emits verified tool facts, catalogue excerpts and their sources; raw model text
 *             never reaches the browser
 *
 * Side effects that reach the browser (SSE) go through `config.configurable.emit`,
 * so the graph itself has no Express dependency and can be tested with fakes.
 */

const TOOL_TIMEOUT_MS = 2500;

const withTimeout = (promise, ms, label) =>
  Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`${label} timed out`)), ms).unref?.()
    ),
  ]);

/**
 * @param {{
 *   tools: Map<string, object>,
 *   llm: { configured: boolean, completeJson: Function, stream: Function },
 *   resolveTour?: { resolve: (q: string) => Promise<object|null>, describe: (id: string) => Promise<object|null> },
 *   log?: { warn?: Function },
 * }} deps
 */
export function buildAssistantGraph({ tools, llm, resolveTour = null, log = {} }) {
  const emitOf = (config) => config?.configurable?.emit ?? (() => {});
  const warn = (...args) => log.warn?.(...args);

  async function classify(state, config) {
    const emit = emitOf(config);
    const pageTourId = state.context.tourId ?? null;

    // Which tour is this about? What the traveller names beats the page they happen to be on,
    // which beats the tour this conversation last discussed. A lookup failure only means "no tour".
    let named = null;
    let ambiguous = false;
    if (resolveTour?.resolveDetailed) {
      const found = await resolveTour.resolveDetailed(state.question).catch(() => null);
      named = found?.match ?? null;
      ambiguous = Boolean(found?.ambiguous);
    } else if (resolveTour) named = await resolveTour.resolve(state.question).catch(() => null);

    // Classification leans on the page tour only: a tour named in the message or remembered
    // from before must not turn "yes" into a question about that tour.
    const prevMemory = readMemory(state.context.memory);
    const { intent, entities, source } = await classifyIntent({
      question: state.question,
      context: { tourId: pageTourId },
      history: state.history,
      memory: prevMemory,
      llm,
    });
    // Do not carry an older tour into a booking request which explicitly names
    // a different (unknown or ambiguous) tour. Let search offer matching choices.
    const explicitBookingTarget = intent === 'booking' && /\b(?:book|reserve)\b.*\b(?:tours?|trips?|packages?)\b/i.test(state.question) && Boolean(searchTerm(state.question));
    const section = intent === 'rag' ? catalogueSection(state.question) : null;
    const waitingForChoice = (['booking','live'].includes(intent) || section) && prevMemory.pendingAction === 'choose_tour';
    const explicitInfoTarget = intent === 'tour_info' && Boolean(overviewTerm(state.question));
    const unresolvedCatalogueTarget = section && hasNamedCatalogueTarget(state.question, section);
    const catalogueLookupTerm = !named && !ambiguous && unresolvedCatalogueTarget ? catalogueTerm(state.question) : null;
    const catalogueNeedsTour = intent === 'rag' && !section && !named &&
      (ambiguous || hasNamedCatalogueTarget(state.question, 'generic') || prevMemory.pendingAction === 'choose_tour');
    const needsChoice = !named && (ambiguous || explicitBookingTarget || explicitInfoTarget || unresolvedCatalogueTarget || catalogueNeedsTour || waitingForChoice);
    const tourId = needsChoice ? null :
      named?.tourId ?? pageTourId ?? state.context.focusTourId ?? prevMemory.selectedTourId ?? null;
    let tour = named;
    if (!tour && tourId && resolveTour) tour = await resolveTour.describe(tourId).catch(() => null);
    emit('intent', { intent, source });
    if (tour) emit('focus', { tourId: tour.tourId, title: tour.title, slug: tour.slug });

    return { intent, entities, tour, memory: prevMemory, context: { ...state.context, tourId, catalogueLookupTerm, catalogueNeedsTour } };
  }

  async function runTools(state, config) {
    const emit = emitOf(config);
    const picks = selectTools({
      intent: state.intent,
      entities: state.entities,
      question: state.question,
      context: state.context,
    });

    const settled = await Promise.all(
      picks.map(async ({ name, args }) => {
        const tool = tools.get(name);
        if (!tool) return { name, group: 'unknown', ok: false, status: STATUS.FAILED, missing: null, error: 'unknown tool' };
        try {
          const out = await withTimeout(tool.run(state.context, args), TOOL_TIMEOUT_MS, name);
          const { status, missing } = classifyData(out.data);
          emit('tool', { name, group: tool.group, ok: true, status });
          return {
            name,
            group: tool.group,
            ok: true,
            status,
            missing,
            data: out.data,
            sources: out.sources ?? [],
            ui: out.ui ?? [],
          };
        } catch (err) {
          // Auth/ownership errors from services (403/404) surface as a failed lookup,
          // never as data. The model is told the lookup failed and nothing else.
          // The real error goes to the server log; the model and browser get a safe summary.
          const { status, publicMessage } = classifyError(err);
          warn({ err, tool: name, status }, 'assistant: tool failed');
          emit('tool', { name, group: tool.group, ok: false, status });
          return { name, group: tool.group, ok: false, status, missing: null, error: publicMessage };
        }
      })
    );

    // UI blocks are built by the tools from database rows and go straight to the
    // browser. They are deliberately NOT part of toolResults, so the model never
    // sees (or gets to rewrite) the cards a traveller will click on.
    const blocks = settled.flatMap((r) => r.ui ?? []);
    if (blocks.length) emit('ui', blocks);

    // A unique public alias (e.g. Jaipur in the catalogue description) may
    // resolve during a structured read-only lookup. Preserve that actual tour
    // in the next turn, never a stale candidate or an invented model name.
    const resolvedTour = !state.tour && settled.find(r => r.ok && ['tour_itinerary_day','tour_catalogue_section','tour_policies','tour_overview'].includes(r.name))?.data?.resolvedTour;
    if (resolvedTour) emit('focus', resolvedTour);
    return {
      ...(resolvedTour ? { tour: resolvedTour, context: { ...state.context, tourId: resolvedTour.tourId } } : {}),
      toolResults: settled.map(({ sources: _s, ui, ...rest }) => ({
        ...rest,
        shows: [...new Set((ui ?? []).map((b) => b.type))],
      })),
    };
  }

  async function respond(state, config) {
    const emit = emitOf(config);
    const signal = config?.configurable?.signal;

    const { answer, sources } = await groundedAnswer(state, llm, { signal, warn });
    signal?.throwIfAborted();
    if (sources.length) emit('sources', sources);
    emit('token', { token: answer });
    const memory = nextMemory({
      prev: state.memory ?? readMemory(state.context.memory),
      intent: state.intent,
      entities: state.entities,
      // The tour in focus even when its title could not be looked up.
      tour: state.tour ?? (state.context.tourId ? { tourId: state.context.tourId } : null),
      toolResults: state.toolResults,
    });
    return { answer, memory, sources };
  }

  return new StateGraph(AssistantState)
    .addNode('classify', classify)
    .addNode('run_tools', runTools)
    .addNode('respond', respond)
    .addEdge(START, 'classify')
    .addConditionalEdges(
      'classify',
      (state) => (state.intent === 'smalltalk' ? 'respond' : 'run_tools'),
      ['run_tools', 'respond']
    )
    .addEdge('run_tools', 'respond')
    .addEdge('respond', END)
    .compile();
}

