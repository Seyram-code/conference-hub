const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const ejs = require('ejs');

test('dashboard template renders without registrations data', async () => {
  const templatePath = path.join(__dirname, '..', 'views', 'admin', 'dashboard.ejs');

  const html = await ejs.renderFile(templatePath, {
    conferences: [],
    registrations: [],
    stripeConfigured: false,
    message: '',
    registrationCount: () => 0,
  });

  assert.match(html, /registered applicants total/);
  assert.match(html, /No conferences yet/);
});
