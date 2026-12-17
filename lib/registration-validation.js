const isoCountries = require("i18n-iso-countries");

isoCountries.registerLocale(require("i18n-iso-countries/langs/en.json"));

const countries = Object.freeze(
  Object.values(isoCountries.getNames("en")).sort((left, right) =>
    left.localeCompare(right, "en")
  )
);
const countrySet = new Set(countries);

function parseIsoDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }

  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value
    ? null
    : date;
}

function getDateYearsBefore(value, years) {
  const date = parseIsoDate(value);
  if (!date || !Number.isInteger(years) || years < 0) return null;

  const year = date.getUTCFullYear() - years;
  const month = date.getUTCMonth();
  const day = Math.min(
    date.getUTCDate(),
    new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  );
  return `${String(year).padStart(4, "0")}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function getDateAfter(value) {
  const date = parseIsoDate(value);
  if (!date) return null;

  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function isAtLeastAgeOn(dateOfBirth, registrationDate, minimumAge = 18) {
  const dob = parseIsoDate(dateOfBirth);
  const latestEligibleDob = getDateYearsBefore(registrationDate, minimumAge);
  return Boolean(dob && latestEligibleDob && dateOfBirth <= latestEligibleDob);
}

function isAfterDate(value, referenceDate) {
  const parsedValue = parseIsoDate(value);
  const parsedReferenceDate = parseIsoDate(referenceDate);
  return Boolean(parsedValue && parsedReferenceDate && value > referenceDate);
}

function isSupportedCountry(value) {
  return countrySet.has(value);
}

module.exports = {
  countries,
  getDateAfter,
  getDateYearsBefore,
  isAfterDate,
  isAtLeastAgeOn,
  isSupportedCountry,
};
