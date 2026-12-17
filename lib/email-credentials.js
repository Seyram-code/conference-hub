function getEmailPassword(environment = process.env) {
  return environment.EMAIL_PASS || environment.EMAIL_PASSWORD;
}

module.exports = { getEmailPassword };
