import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = (path) => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');

test('dashboard navigation retains all nine account sections', () => {
  const shell = source('pages/Dashboard.jsx');
  for (const path of ['', '/profile', '/trips', '/saved', '/reviews', '/documents', '/payments', '/support', '/preferences']) {
    assert.ok(shell.includes("to: '/dashboard" + path + "'"), path);
  }
  assert.ok(shell.includes('<Outlet />'));
  assert.doesNotMatch(shell, />Personal dashboard<|Everything about your trips lives here|Suggestions are tuned/);
});

test('dashboard modules omit promotional and technical filler', () => {
  const cases = [
    ['pages/dashboard/Overview.jsx', /Browse as long as you like|Reviews you leave on a tour show up here|back to you/],
    ['pages/dashboard/Profile.jsx', /What we call you|Cloudinary works well|near me” results are guesses/],
    ['pages/dashboard/Preferences.jsx', /Delivery is not wired up yet|that one is your receipt|the map will route you/],
    ['pages/dashboard/Reviews.jsx', /Everything you write on a tour is collected here|fastest way to remember your own/],
    ['pages/dashboard/Documents.jsx', /PDFs are built when you ask|nothing is deducted or changed/],
    ['pages/dashboard/Payments.jsx', /Every attempt against your account|Not charged\. Your bank|This payment has not passed signature verification/],
    ['pages/dashboard/Support.jsx', /We answer within one working day|Prefer to talk\?|help@tourmate\.dev|141 234 5678/],
    ['pages/MyBookings.jsx', /Browse as long as you like|Every booking, invoice reference/],
    ['pages/Wishlist.jsx', /Save tours you like to find them here/],
  ];
  for (const [path, phrase] of cases) assert.doesNotMatch(source(path), phrase, path);
});

test('essential dashboard actions and actionable notices remain available', () => {
  const cases = [
    ['pages/dashboard/Profile.jsx', ['api.updateProfile', 'api.changePassword', 'At least 10 characters', 'Contact support to change your email', '<LocationPicker />', 'Profile saved.']],
    ['pages/dashboard/Preferences.jsx', ['api.updatePreferences', 'Payments are charged in INR.', 'Notification delivery is not active yet.', 'prefs.notifications']],
    ['pages/dashboard/Documents.jsx', ['api.ticketPdf', 'api.invoicePdf', 'Ticket PDF', 'Invoice PDF', '<ErrorNote']],
    ['pages/dashboard/Payments.jsx', ['p.failureReason', 'p.refund.reference', 'Payment verification pending. Contact support before travelling.', '/dashboard/support']],
    ['pages/dashboard/Support.jsx', ['api.createTicket', 'api.replyToTicket', 'New ticket', 'This ticket is closed.', 'Send reply']],
    ['pages/MyBookings.jsx', ['api.cancel', 'Finish paying', 'Seat holds expire shortly.', 'Any refund is subject to the tour policy.']],
    ['pages/Wishlist.jsx', ['wishlist.setSaved', 'Undo', 'Search saved tours', 'Clear search']],
  ];
  for (const [path, required] of cases) {
    const contents = source(path);
    for (const phrase of required) assert.ok(contents.includes(phrase), path + ': ' + phrase);
  }
});
