// Booking management is read-only. Only the authenticated dashboard can perform a change.
import { istDate, addDays } from '../dates.js';

export const managementTools = (deps) => [
  ...['cancellation_preview', 'refund_status', 'reschedule_options'].map((name) => ({
    name, group: 'booking',
    async run(ctx, { bookingRef, bookingId, dateRange, dateProblem } = {}) {
      if (!ctx.user?.id) return { data: { requiresAuth: true } };
      if (!bookingRef && !bookingId) return { data: { needsBookingId: true } };
      const b = await deps.db.queryOne(
        `SELECT b.id, b.reference, b.status, b.seat_count, b.total_amount,
                b.booking_date::text AS booking_date, b.tour_id, t.title,
                t.refund_policy, p.status AS payment_status, p.refund_amount, p.refunded_at
           FROM bookings b JOIN tours t ON t.id = b.tour_id
           LEFT JOIN LATERAL (
              SELECT status, refund_amount, refunded_at FROM payments
               WHERE booking_id = b.id
               ORDER BY (refund_amount IS NOT NULL) DESC, (status = 'CAPTURED') DESC, created_at DESC LIMIT 1
           ) p ON TRUE
          WHERE b.user_id = $1 AND (b.id::text = $2 OR b.reference = $2)`,
        [ctx.user.id, bookingId ?? bookingRef]
      );
      if (!b) return { data: { managementNotFound: true } };
      const data = {
        management: name, reference: b.reference, bookingStatus: b.status,
        tour: b.title, date: b.booking_date, seatCount: b.seat_count,
        paymentStatus: b.payment_status ?? null,
        recordedRefundAmount: b.refund_amount ?? null,
        refundedAt: b.refunded_at ?? null,
      };
      if (name === 'cancellation_preview') {
        const daysBefore = Math.floor((new Date(b.booking_date) - Date.now()) / 86400000);
        const tier = (Array.isArray(b.refund_policy) ? b.refund_policy : [])
          .filter(p => daysBefore >= p.daysBefore).sort((a,c) => c.daysBefore-a.daysBefore)[0];
        data.canRequestCancellation = ['PENDING','CONFIRMED'].includes(b.status);
        data.policyRefundPercent = tier?.refundPercent ?? 0;
        data.estimatedRefund = b.payment_status === 'CAPTURED' && data.canRequestCancellation
          ? (Number(b.total_amount) * data.policyRefundPercent / 100).toFixed(2) : null;
      }
      if (name === 'reschedule_options') {
        if (dateProblem) return { data: { dateProblem } };
        const from = dateRange?.from ?? istDate(new Date());
        const to = dateRange?.to ?? addDays(from, 45);
        const calendar = await deps.booking.getCalendar({ tourId: b.tour_id, from, to });
        data.dates = calendar.filter(d => d.isOpen && d.date !== b.booking_date && d.availableSeats >= b.seat_count)
          .slice(0, 10).map(d => ({ date: d.date, seatsLeft: d.availableSeats }));
      }
      return { data, sources: [{ kind: 'booking', ref: b.reference }],
        ui: [{ type: 'booking_management', ...data }] };
    }
  })),
];
