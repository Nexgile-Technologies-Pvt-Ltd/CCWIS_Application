// The stand-in CCWIS's test switches (test/stand-in-ccwis/src/server.ts, /__stand-in; API contract §12).
// Maestro runs this script on the computer that drives the emulator or simulator, so it reaches the
// server at SERVER_URL (http://localhost:4400 in CI), not at the address the app uses.
//
// ACTION (passed with `env:` in the flow):
//   offline | online          CCWIS stops or starts answering the app (the network is "down").
//   reset                     Online, and CCWIS_USER's devices active again: what a flow may have
//                             changed, so a failed flow does not fail the ones after it.
//   device-status             Sets CCWIS_USER's devices to DEVICE_STATUS (active, revoked or wipe).
//   mark                      Remembers "now", so expect-audit only counts what the app sends after it.
//   expect-audit              Fails unless CCWIS recorded COMMAND (for example contact.record) after mark.
//                             With WAIT_SECONDS, waits up to that long for it on the server, without
//                             reading the phone's screen meanwhile, and says how long it took.
//   expect-device             Fails unless CCWIS_USER has a registered device with DEVICE_STATUS
//                             within about 30 seconds (the app registers it in the background).
//   appearance                Turns the phone light or dark (APPEARANCE) while the app stays open:
//                             the device test script (ci/follow-appearance.sh) sets it on the
//                             emulator or simulator; this waits until it has.

var base = (typeof SERVER_URL !== 'undefined' && SERVER_URL ? SERVER_URL : 'http://localhost:4400') + '/__stand-in';

function call(method, path, body) {
  var res =
    method === 'GET'
      ? http.get(base + path)
      : http.post(base + path, { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  if (res.status !== 200) throw new Error('Stand-in CCWIS ' + method + ' ' + path + ' answered ' + res.status + ': ' + res.body);
  return json(res.body);
}

// Values the flow passes with `env:`. Maestro defines them as globals, so read each one by name.
var ENV = {
  ACTION: typeof ACTION !== 'undefined' ? ACTION : '',
  CCWIS_USER: typeof CCWIS_USER !== 'undefined' ? CCWIS_USER : '',
  DEVICE_STATUS: typeof DEVICE_STATUS !== 'undefined' ? DEVICE_STATUS : '',
  COMMAND: typeof COMMAND !== 'undefined' ? COMMAND : '',
  APPEARANCE: typeof APPEARANCE !== 'undefined' ? APPEARANCE : '',
  WAIT_SECONDS: typeof WAIT_SECONDS !== 'undefined' ? WAIT_SECONDS : '',
};

function arg(name, fallback) {
  var v = ENV[name];
  if (v === undefined || v === null || v === '') {
    if (fallback === undefined) throw new Error('stand-in.js needs ' + name);
    return fallback;
  }
  return String(v);
}

function devicesOf(user) {
  return call('GET', '/summary').devices.filter(function (d) {
    return d.user === user;
  });
}

var action = arg('ACTION');

if (action === 'offline' || action === 'online') {
  call('POST', '/switches', { offline: action === 'offline' });
  console.log('Stand-in CCWIS is ' + action);
} else if (action === 'reset') {
  call('POST', '/switches', { offline: false });
  var mine = devicesOf(arg('CCWIS_USER', 'worker1')).filter(function (d) {
    return d.status !== 'active';
  });
  mine.forEach(function (d) {
    call('POST', '/devices/' + encodeURIComponent(d.deviceId) + '/status', { status: 'active' });
  });
  console.log('Stand-in CCWIS is online; ' + mine.length + ' device(s) set back to active');
} else if (action === 'device-status') {
  var user = arg('CCWIS_USER', 'worker1');
  var status = arg('DEVICE_STATUS');
  var devices = devicesOf(user);
  if (!devices.length) throw new Error('No device registered for ' + user);
  devices.forEach(function (d) {
    call('POST', '/devices/' + encodeURIComponent(d.deviceId) + '/status', { status: status });
  });
  console.log('Set ' + devices.length + ' device(s) of ' + user + ' to ' + status);
} else if (action === 'appearance') {
  var want = arg('APPEARANCE');
  if (want !== 'light' && want !== 'dark') throw new Error('APPEARANCE must be light or dark, not ' + want);
  call('POST', '/switches', { appearance: want });
  var applied;
  for (var i = 0; i < 3 && applied !== want; i++) applied = call('GET', '/switches?appearanceApplied=' + want + '&waitMs=10000').appearanceApplied;
  if (applied !== want) throw new Error('The phone was not set to ' + want + ' within 30 seconds (ci/follow-appearance.sh applied ' + applied + ')');
  console.log('The phone is ' + want);
} else if (action === 'mark') {
  output.mark = new Date(Date.now() - 1000).toISOString();
  console.log('Mark ' + output.mark);
} else if (action === 'expect-audit') {
  var command = 'mobile.' + arg('COMMAND');
  var since = output.mark || '1970-01-01T00:00:00.000Z';
  var waitSeconds = Number(arg('WAIT_SECONDS', '0'));
  var started = Date.now();
  var matching = function () {
    // The server holds each request up to 10 seconds until it has the command (none without waitMs).
    var query = '/audit' + (waitSeconds > 0 ? '?action=' + encodeURIComponent(command) + '&since=' + encodeURIComponent(since) + '&waitMs=10000' : '');
    return call('GET', query).audit.filter(function (a) {
      return a.action === command && a.at >= since;
    });
  };
  var hits = matching();
  while (!hits.length && Date.now() - started < waitSeconds * 1000) hits = matching();
  if (!hits.length) throw new Error('CCWIS has no ' + command + ' from this device since ' + since + (waitSeconds > 0 ? ' (waited ' + waitSeconds + ' s)' : ''));
  console.log('CCWIS recorded ' + hits.length + ' x ' + command + (waitSeconds > 0 ? ' after ' + Math.round((Date.now() - started) / 1000) + ' s' : ''));
} else if (action === 'expect-device') {
  var who = arg('CCWIS_USER', 'worker1');
  var want = arg('DEVICE_STATUS', 'active');
  // The server holds each request up to 8 seconds until there is such a device.
  var query = '/devices?user=' + encodeURIComponent(who) + '&status=' + encodeURIComponent(want) + '&waitMs=8000';
  var found = [];
  for (var i = 0; i < 4 && !found.length; i++) found = call('GET', query).devices;
  if (!found.length) throw new Error('No ' + want + ' device registered for ' + who);
  console.log(who + ' has ' + found.length + ' ' + want + ' device(s): ' + found[0].platform);
} else {
  throw new Error('Unknown ACTION ' + action);
}
