const BASE = 'http://127.0.0.1:8787';
let cookie = '';

async function call(method, path, body, extraHeaders = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...extraHeaders,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}

const log = (label, ok, info = '') => console.log(`${ok ? 'PASS' : 'FAIL'} | ${label}${info ? ' | ' + info : ''}`);

// 1. health
const health = await call('GET', '/api/health');
log('health', health.status === 200, JSON.stringify(health.data));

// 2. login
const login = await call('POST', '/api/auth/login', { password: 'sadiyahya' });
log('login', login.status === 200 && login.data.ok);

// 3. bootstrap
const boot = await call('GET', '/api/bootstrap');
const emails = boot.data.emails || [];
const withCase = emails.filter((e) => e.courtCase?.caseRef);
log('bootstrap emails', emails.length === 8, `count=${emails.length}`);
log('court cases detected', withCase.length >= 3, withCase.map((e) => `${e.id}:${e.courtCase.caseRef}:${e.courtCase.mode}`).join(', '));
log('bootstrap has courtLookups', Array.isArray(boot.data.courtLookups), `lookups=${boot.data.courtLookups?.length}`);
log('settings has court+extension', Boolean(boot.data.settings.court && boot.data.settings.extension?.token), `token=${boot.data.settings.extension?.token ? 'present' : 'missing'}`);

const token = boot.data.settings.extension.token;

// 4. court lookup seed-4
const lk = await call('POST', '/api/emails/seed-4/court-lookup', { renew: true });
log('court-lookup seed-4', lk.status === 200 && lk.data.ok, `caseRef=${lk.data.lookup?.caseRef} deliverVia=${lk.data.lookup?.deliverVia} url=${String(lk.data.url).slice(0, 90)}`);
const lookupId = lk.data.lookup?.id;

// 5. extension ping / peek
const ping = await call('GET', '/api/extension/ping', null, { 'X-Mizan-Token': token });
log('extension ping', ping.status === 200 && ping.data.ok, JSON.stringify(ping.data));
const peek = await call('GET', '/api/extension/next-job?peek=1', null, { 'X-Mizan-Token': token });
log('extension peek (app job not delivered)', peek.status === 200 && peek.data.pending === 0, JSON.stringify(peek.data));

// 6. progress
const prog = await call('POST', '/api/court/result', { type: 'MAHAKIM_PROGRESS', payload: { caseId: lookupId, pct: 40, step: 'قراءة معطيات الملف' } });
log('court progress', prog.status === 200 && prog.data.lookup?.status === 'in_progress', `status=${prog.data.lookup?.status}`);

// 7. result
const resultPayload = {
  type: 'MAHAKIM_RESULT',
  payload: {
    status: 'APPEAL_DETAILS',
    caseId: lookupId,
    nextSessionDate: '26/12/2026',
    nextSessionTime: '09:00',
    period: 'صباحا',
    judge: 'المستشار أحمد',
    courtName: 'محكمة الاستئناف بالدار البيضاء',
    courtFileNo: '2026/1101/6639',
    appealRef: '6639/1101/2026',
  },
};
const r1 = await call('POST', '/api/court/result', resultPayload);
log('court result', r1.status === 200 && r1.data.applied, `priority=${r1.data.email?.priority} deadline=${r1.data.email?.deadline} hearing=${r1.data.email?.hearing?.dateText} escalatedTo=${r1.data.outcome?.escalatedTo}`);

// duplicate
const r2 = await call('POST', '/api/court/result', resultPayload);
log('court result duplicate ignored', r2.status === 200 && r2.data.duplicate === true && r2.data.applied === false, `duplicate=${r2.data.duplicate}`);

// 8. court settings
const cs = await call('PUT', '/api/settings/court', { appealDays: 45, autoLookupOnOpen: false });
log('save court settings', cs.status === 200 && cs.data.settings.court.appealDays === 45 && cs.data.settings.court.autoLookupOnOpen === false, `appealDays=${cs.data.settings?.court?.appealDays}`);
const csBack = await call('PUT', '/api/settings/court', { appealDays: 30, autoLookupOnOpen: true });
log('restore court settings', csBack.status === 200 && csBack.data.settings.court.appealDays === 30, `appealDays=${csBack.data.settings?.court?.appealDays}`);

// 9. extension delivery via job
const lkExt = await call('POST', '/api/emails/seed-2/court-lookup', { renew: true, via: 'extension' });
log('court-lookup seed-2 via extension', lkExt.status === 200 && lkExt.data.lookup.deliverVia === 'extension', `lookup=${lkExt.data.lookup?.id}`);
const next = await call('GET', '/api/extension/next-job', null, { 'X-Mizan-Token': token });
log('extension next-job returns job', next.status === 200 && next.data.job && next.data.job.caseRef === '245/1101/2026', `job=${next.data.job?.caseRef}`);
const extResult = await call('POST', '/api/extension/result', {
  type: 'MAHAKIM_RESULT',
  payload: { status: 'PRIMARY_ASSIGNED', caseId: next.data.job.id, nextSessionDate: '18/01/2027', nextSessionTime: '10:30', courtName: 'المحكمة الابتدائية بالدار البيضاء', courtFileNo: '245/1101/2026' },
}, { 'X-Mizan-Token': token });
log('extension result applies', extResult.status === 200 && extResult.data.applied, `email=${extResult.data.email?.id} hearing=${extResult.data.email?.hearing?.dateText} priority=${extResult.data.email?.priority}`);
const extProg = await call('POST', '/api/extension/progress', { caseId: 'nonexistent', pct: 10, step: 'x' }, { 'X-Mizan-Token': token });
log('extension progress 404 for unknown', extProg.status === 404);

// 10. unauthorized access blocked
cookie = '';
const unauth = await call('GET', '/api/emails');
log('unauth blocked', unauth.status === 401);
const badLogin = await call('POST', '/api/auth/login', { password: 'wrong' });
log('bad login rejected', badLogin.status === 400 || badLogin.status === 401, `status=${badLogin.status}`);
