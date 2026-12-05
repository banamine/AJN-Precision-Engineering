import assert from 'node:assert/strict';
import test from 'node:test';
import { WEATHER_CITIES, weatherCityForTurn } from './useOnAirData';

test('weather cities: mostly U.S. cities, with the Canadian ones the owner chose spread through the list', () => {
  const us = WEATHER_CITIES.filter((c) => c.country === 'United States').map((c) => c.name);
  const ca = WEATHER_CITIES.filter((c) => c.country === 'Canada').map((c) => c.name).sort();
  assert.deepEqual(ca, ['Calgary', 'Montreal', 'Ottawa', 'Quebec City', 'Toronto', 'Vancouver']);
  for (const n of ['New York City', 'Los Angeles', 'Chicago', 'San Francisco', 'Boston', 'Miami']) assert.ok(us.includes(n), n);   // the original six stay
  for (const n of ['Denver', 'Seattle', 'Phoenix', 'Austin', 'Atlanta', 'Salt Lake City', 'Washington DC', 'Orlando', 'Charlotte', 'Houston', 'Nashville']) assert.ok(us.includes(n), n);
  assert.ok(us.length >= 2 * ca.length, `${us.length} U.S. vs ${ca.length} Canadian`);
  assert.equal(new Set(WEATHER_CITIES.map((c) => c.name)).size, WEATHER_CITIES.length);
});
test('no two Canadian cities in a row, and no more than three U.S. cities between Canadian ones', () => {
  const flags = WEATHER_CITIES.map((c) => c.country === 'Canada');
  flags.forEach((f, i) => { if (f) assert.ok(!flags[(i + 1) % flags.length], `Canadian pair at ${i}`); });
  let run = 0; let longest = 0;
  for (let i = 0; i < flags.length * 2; i++) { run = flags[i % flags.length] ? 0 : run + 1; longest = Math.max(longest, run); }
  assert.ok(longest <= 3, `run of ${longest} U.S. cities`);
});
test('the city is the Nth appearance of the panel, in list order, and wraps (also for negative turns)', () => {
  assert.equal(weatherCityForTurn(0).name, WEATHER_CITIES[0].name);
  assert.equal(weatherCityForTurn(1).name, WEATHER_CITIES[1].name);
  assert.equal(weatherCityForTurn(WEATHER_CITIES.length).name, WEATHER_CITIES[0].name);
  assert.equal(weatherCityForTurn(-1).name, WEATHER_CITIES[WEATHER_CITIES.length - 1].name);
});
test('every weather city has a photo category on the server under the same key', async () => {
  const { CITY_CATEGORIES } = await import('../../server/cityPhotos');
  const { cityKeyOf } = await import('./useOnAirData');
  for (const c of WEATHER_CITIES) assert.ok(CITY_CATEGORIES[cityKeyOf(c.name)], c.name);
  // and the server has no unused extras
  assert.deepEqual(Object.keys(CITY_CATEGORIES).sort(), WEATHER_CITIES.map((c) => cityKeyOf(c.name)).sort());
});
