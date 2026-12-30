import React, { useState, useEffect, useCallback, useRef } from 'react';
import axios from 'axios';

const API = 'https://api.menteecollege.com/api/messaging';
const VARS = ['first_name', 'last_name', 'cohort', 'email', 'phone'];

const authHeader = () => {
  const u = JSON.parse(localStorage.getItem('userInfo') || '{}');
  return { headers: { Authorization: `Bearer ${u?.token || u?.access || ''}` } };
};

const S = {
  page: { maxWidth: 960, margin: '0 auto', padding: 24, fontFamily: 'system-ui, sans-serif', color: '#1a2233' },
  tabs: { display: 'flex', gap: 8, borderBottom: '1px solid #e3e8ef', marginBottom: 20 },
  tab: (a) => ({ padding: '10px 16px', cursor: 'pointer', border: 'none', background: 'none',
    borderBottom: a ? '2px solid #1a73e8' : '2px solid transparent', color: a ? '#1a73e8' : '#6b7280', fontWeight: 600 }),
  card: { border: '1px solid #e3e8ef', borderRadius: 12, padding: 16, marginBottom: 14, background: '#fff' },
  label: { fontSize: 12, fontWeight: 700, letterSpacing: 0.5, color: '#6b7280', display: 'block', margin: '12px 0 6px' },
  input: { width: '100%', padding: 10, border: '1px solid #d7dde5', borderRadius: 8, fontSize: 14, boxSizing: 'border-box' },
  btn: (bg = '#1a73e8') => ({ padding: '10px 16px', background: bg, color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer', fontWeight: 600, fontSize: 14 }),
  ghost: { padding: '8px 12px', background: '#f1f5f9', color: '#334155', border: '1px solid #d7dde5', borderRadius: 8, cursor: 'pointer', fontSize: 13 },
  chip: { padding: '4px 10px', background: '#eef2ff', borderRadius: 16, fontSize: 12, marginRight: 6 },
  badge: (c) => ({ padding: '2px 8px', borderRadius: 10, fontSize: 12, fontWeight: 600, color: '#fff', background: c }),
  row: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' },
  th: { textAlign: 'left', fontSize: 12, color: '#6b7280', padding: '8px 6px', borderBottom: '1px solid #e3e8ef' },
  td: { padding: '8px 6px', borderBottom: '1px solid #f1f5f9', fontSize: 13 },
};
const STATUS_COLOR = { sent: '#16a34a', pending: '#d97706', failed: '#dc2626', cancelled: '#6b7280' };

export default function MessagesScreen() {
  const [tab, setTab] = useState('compose');
  const [stats, setStats] = useState({});
  const [cohorts, setCohorts] = useState([]);

  const refreshStats = useCallback(() => {
    axios.get(`${API}/stats/`, authHeader()).then(r => setStats(r.data)).catch(() => {});
  }, []);
  useEffect(() => {
    refreshStats();
    axios.get(`${API}/cohorts/`, authHeader()).then(r => setCohorts(r.data)).catch(() => {});
  }, [refreshStats]);

  return (
    <div style={S.page}>
      <h1 style={{ margin: '0 0 4px' }}>Messages</h1>
      <div style={{ ...S.row, color: '#6b7280', fontSize: 13, marginBottom: 16 }}>
        <span>✅ Sent today: <b>{stats.sent_today ?? '—'}</b></span>
        <span>⏳ Pending: <b>{stats.pending ?? '—'}</b></span>
        <span>⚠️ Failed: <b>{stats.failed ?? '—'}</b></span>
        {stats.sms_enabled === false && <span style={{ color: '#dc2626' }}>· SMS disabled (add valid Twilio creds)</span>}
      </div>

      <div style={S.tabs}>
        {['compose', 'templates', 'rules', 'log'].map(t => (
          <button key={t} style={S.tab(tab === t)} onClick={() => setTab(t)}>
            {{ compose: 'Compose', templates: 'Templates', rules: 'Automation', log: 'History' }[t]}
          </button>
        ))}
      </div>

      {tab === 'compose' && <Compose cohorts={cohorts} smsEnabled={stats.sms_enabled} onSent={refreshStats} />}
      {tab === 'templates' && <Templates />}
      {tab === 'rules' && <Rules cohorts={cohorts} onFire={refreshStats} />}
      {tab === 'log' && <Log onChange={refreshStats} />}
    </div>
  );
}

// ─────────────────────────── COMPOSE ───────────────────────────
function Compose({ cohorts, smsEnabled, onSent }) {
  const [channel, setChannel] = useState('email');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [audience, setAudience] = useState('all_students');
  const [cohortId, setCohortId] = useState('');
  const [studentQuery, setStudentQuery] = useState('');
  const [studentResults, setStudentResults] = useState([]);
  const [students, setStudents] = useState([]); // {id,label}
  const [scheduleOn, setScheduleOn] = useState(false);
  const [sendAt, setSendAt] = useState('');
  const [preview, setPreview] = useState({ count: null, sample_preview: '', sample_name: '' });
  const [busy, setBusy] = useState(false);
  const [templates, setTemplates] = useState([]);
  const bodyRef = useRef(null);

  useEffect(() => { axios.get(`${API}/templates/`, authHeader()).then(r => setTemplates(r.data)).catch(() => {}); }, []);

  // Live audience count + sample preview (debounced).
  useEffect(() => {
    const t = setTimeout(() => {
      const params = new URLSearchParams({ audience, body });
      if (cohortId) params.set('cohort_id', cohortId);
      students.forEach(s => params.append('student_ids', s.id));
      axios.get(`${API}/audience-preview/?${params}`, authHeader())
        .then(r => setPreview(r.data)).catch(() => {});
    }, 400);
    return () => clearTimeout(t);
  }, [audience, cohortId, students, body]);

  const insertVar = (v) => {
    const el = bodyRef.current;
    const tok = `{${v}}`;
    if (!el) { setBody(b => b + tok); return; }
    const s = el.selectionStart, e = el.selectionEnd;
    setBody(b => b.slice(0, s) + tok + b.slice(e));
  };

  const searchStudents = (q) => {
    setStudentQuery(q);
    if (!q) return setStudentResults([]);
    axios.get(`${API}/student-search/?q=${encodeURIComponent(q)}`, authHeader())
      .then(r => setStudentResults(r.data)).catch(() => {});
  };

  const payload = () => ({
    channel, subject, body, audience,
    cohort_id: audience === 'cohort' ? cohortId : undefined,
    student_ids: audience === 'students' ? students.map(s => s.id) : undefined,
    send_at: scheduleOn && sendAt ? new Date(sendAt).toISOString() : undefined,
  });

  const doSend = async (extra = {}) => {
    if (!body.trim()) return alert('Message body is required.');
    if (!extra.test && (preview.count === 0)) return alert('No recipients match this audience.');
    if (!extra.test && preview.count > 25 && !window.confirm(`Send to ${preview.count} students?`)) return;
    setBusy(true);
    try {
      const r = await axios.post(`${API}/compose/`, { ...payload(), ...extra }, authHeader());
      if (extra.test) alert(`Test sent to ${r.data.test_sent_to}`);
      else alert(r.data.scheduled ? `Scheduled ${r.data.created} message(s).` : `Sending ${r.data.created} message(s) now.`);
      onSent && onSent();
    } catch (e) { alert(e?.response?.data?.error || 'Send failed.'); }
    finally { setBusy(false); }
  };

  const saveTemplate = async () => {
    const name = window.prompt('Template name?');
    if (!name) return;
    await axios.post(`${API}/templates/`, { name, channel, subject, body }, authHeader());
    axios.get(`${API}/templates/`, authHeader()).then(r => setTemplates(r.data));
    alert('Template saved.');
  };

  return (
    <div style={S.card}>
      <div style={S.row}>
        <label><input type="radio" checked={channel === 'email'} onChange={() => setChannel('email')} /> Email</label>
        <label style={{ opacity: smsEnabled ? 1 : 0.5 }} title={smsEnabled ? '' : 'Add valid Twilio creds to enable SMS'}>
          <input type="radio" disabled={!smsEnabled} checked={channel === 'sms'} onChange={() => setChannel('sms')} /> SMS
        </label>
        {templates.length > 0 && (
          <select style={{ ...S.input, width: 220, marginLeft: 'auto' }} defaultValue=""
            onChange={e => { const t = templates.find(x => String(x.id) === e.target.value); if (t) { setChannel(t.channel); setSubject(t.subject); setBody(t.body); } }}>
            <option value="">Load a template…</option>
            {templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        )}
      </div>

      {channel === 'email' && (<>
        <label style={S.label}>SUBJECT</label>
        <input style={S.input} value={subject} onChange={e => setSubject(e.target.value)} placeholder="Subject line" />
      </>)}

      <label style={S.label}>MESSAGE</label>
      <div style={{ ...S.row, marginBottom: 6 }}>
        {VARS.map(v => <button key={v} style={S.ghost} onClick={() => insertVar(v)}>+ {`{${v}}`}</button>)}
      </div>
      <textarea ref={bodyRef} style={{ ...S.input, minHeight: 120, resize: 'vertical' }} value={body}
        onChange={e => setBody(e.target.value)} placeholder="Hi {first_name}, ..." />

      <label style={S.label}>AUDIENCE</label>
      <div style={S.row}>
        {[['all_students', 'All students'], ['cohort', 'A cohort'], ['students', 'Specific students']].map(([v, l]) => (
          <label key={v}><input type="radio" checked={audience === v} onChange={() => setAudience(v)} /> {l}</label>
        ))}
      </div>
      {audience === 'cohort' && (
        <select style={{ ...S.input, marginTop: 8 }} value={cohortId} onChange={e => setCohortId(e.target.value)}>
          <option value="">Select a cohort…</option>
          {cohorts.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
      )}
      {audience === 'students' && (
        <div style={{ marginTop: 8 }}>
          <input style={S.input} value={studentQuery} onChange={e => searchStudents(e.target.value)} placeholder="Search students by name…" />
          {studentResults.map(s => (
            <div key={s.id} style={{ ...S.row, padding: '4px 0' }}>
              <span>{s.label}</span>
              <button style={S.ghost} onClick={() => { if (!students.find(x => x.id === s.id)) setStudents([...students, s]); }}>Add</button>
            </div>
          ))}
          <div style={{ marginTop: 6 }}>
            {students.map(s => <span key={s.id} style={S.chip}>{s.label} <b style={{ cursor: 'pointer' }} onClick={() => setStudents(students.filter(x => x.id !== s.id))}>×</b></span>)}
          </div>
        </div>
      )}

      <div style={{ ...S.card, background: '#f8fafc', marginTop: 14 }}>
        <div><b>Recipients:</b> {preview.count == null ? '…' : preview.count} student(s)</div>
        {preview.sample_preview ? (
          <div style={{ marginTop: 6, fontSize: 13, color: '#475569' }}>
            <b>Preview for {preview.sample_name}:</b><br />{preview.sample_preview}
          </div>
        ) : null}
      </div>

      <label style={S.label}><input type="checkbox" checked={scheduleOn} onChange={e => setScheduleOn(e.target.checked)} /> Schedule for later</label>
      {scheduleOn && <input type="datetime-local" style={S.input} value={sendAt} onChange={e => setSendAt(e.target.value)} />}

      <div style={{ ...S.row, marginTop: 16 }}>
        {!scheduleOn && <button style={S.btn()} disabled={busy} onClick={() => doSend()}>Send now</button>}
        {scheduleOn && <button style={S.btn()} disabled={busy || !sendAt} onClick={() => doSend()}>Schedule</button>}
        <button style={S.btn('#0891b2')} disabled={busy} onClick={() => doSend({ test: true })}>Send test to me</button>
        <button style={S.ghost} onClick={saveTemplate}>Save as template</button>
      </div>
    </div>
  );
}

// ─────────────────────────── TEMPLATES ───────────────────────────
function Templates() {
  const [items, setItems] = useState([]);
  const [form, setForm] = useState({ name: '', channel: 'email', subject: '', body: '' });
  const load = () => axios.get(`${API}/templates/`, authHeader()).then(r => setItems(r.data)).catch(() => {});
  useEffect(load, []);
  const create = async () => {
    if (!form.name || !form.body) return alert('Name and body required.');
    await axios.post(`${API}/templates/`, form, authHeader());
    setForm({ name: '', channel: 'email', subject: '', body: '' }); load();
  };
  const del = async (id) => { if (window.confirm('Delete template?')) { await axios.delete(`${API}/templates/${id}/`, authHeader()); load(); } };
  return (
    <div>
      <div style={S.card}>
        <label style={S.label}>NEW TEMPLATE</label>
        <input style={S.input} placeholder="Name" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
        <div style={{ ...S.row, marginTop: 8 }}>
          <select style={{ ...S.input, width: 140 }} value={form.channel} onChange={e => setForm({ ...form, channel: e.target.value })}>
            <option value="email">Email</option><option value="sms">SMS</option>
          </select>
          <input style={S.input} placeholder="Subject (email)" value={form.subject} onChange={e => setForm({ ...form, subject: e.target.value })} />
        </div>
        <textarea style={{ ...S.input, minHeight: 90, marginTop: 8 }} placeholder="Body with {first_name} …" value={form.body} onChange={e => setForm({ ...form, body: e.target.value })} />
        <button style={{ ...S.btn(), marginTop: 10 }} onClick={create}>Save template</button>
      </div>
      {items.map(t => (
        <div key={t.id} style={S.card}>
          <div style={S.row}><b>{t.name}</b><span style={S.chip}>{t.channel}</span>
            <button style={{ ...S.ghost, marginLeft: 'auto' }} onClick={() => del(t.id)}>Delete</button></div>
          {t.subject && <div style={{ color: '#6b7280', fontSize: 13 }}>Subject: {t.subject}</div>}
          <div style={{ fontSize: 13, marginTop: 4, whiteSpace: 'pre-wrap' }}>{t.body}</div>
        </div>
      ))}
    </div>
  );
}

// ─────────────────────────── RULES ───────────────────────────
function Rules({ cohorts, onFire }) {
  const [items, setItems] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [form, setForm] = useState({ name: '', template: '', trigger: 'manual', audience: 'all_students', cohort: '', offset_days: 0, active: true });
  const load = () => axios.get(`${API}/rules/`, authHeader()).then(r => setItems(r.data)).catch(() => {});
  useEffect(() => { load(); axios.get(`${API}/templates/`, authHeader()).then(r => setTemplates(r.data)); }, []);
  const create = async () => {
    if (!form.name || !form.template) return alert('Name and template required.');
    const body = { ...form, cohort: form.cohort || null };
    await axios.post(`${API}/rules/`, body, authHeader());
    setForm({ name: '', template: '', trigger: 'manual', audience: 'all_students', cohort: '', offset_days: 0, active: true }); load();
  };
  const sendNow = async (id) => { if (window.confirm('Send this rule to its whole audience now?')) { const r = await axios.post(`${API}/rules/${id}/send_now/`, {}, authHeader()); alert(`Queued ${r.data.queued} message(s).`); onFire && onFire(); } };
  const runScan = async () => { await axios.post(`${API}/rules/run_scan/`, {}, authHeader()); alert('Trigger scan queued.'); };
  const toggle = async (r) => { await axios.patch(`${API}/rules/${r.id}/`, { active: !r.active }, authHeader()); load(); };
  const del = async (id) => { if (window.confirm('Delete rule?')) { await axios.delete(`${API}/rules/${id}/`, authHeader()); load(); } };
  return (
    <div>
      <button style={{ ...S.ghost, marginBottom: 12 }} onClick={runScan}>↻ Run trigger scan now</button>
      <div style={S.card}>
        <label style={S.label}>NEW RULE</label>
        <input style={S.input} placeholder="Rule name" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
        <div style={{ ...S.row, marginTop: 8 }}>
          <select style={{ ...S.input, flex: 1 }} value={form.template} onChange={e => setForm({ ...form, template: e.target.value })}>
            <option value="">Template…</option>{templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <select style={{ ...S.input, flex: 1 }} value={form.trigger} onChange={e => setForm({ ...form, trigger: e.target.value })}>
            <option value="manual">Manual only</option>
            <option value="cohort_date_offset">N days from cohort start</option>
            <option value="document_expiring">N days before doc expires</option>
          </select>
        </div>
        <div style={{ ...S.row, marginTop: 8 }}>
          <select style={{ ...S.input, flex: 1 }} value={form.audience} onChange={e => setForm({ ...form, audience: e.target.value })}>
            <option value="all_students">All students</option><option value="cohort">A cohort</option>
          </select>
          {(form.audience === 'cohort' || form.trigger === 'cohort_date_offset') && (
            <select style={{ ...S.input, flex: 1 }} value={form.cohort} onChange={e => setForm({ ...form, cohort: e.target.value })}>
              <option value="">Cohort…</option>{cohorts.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          )}
          <input type="number" style={{ ...S.input, width: 110 }} value={form.offset_days} onChange={e => setForm({ ...form, offset_days: parseInt(e.target.value || '0', 10) })} placeholder="offset days" />
        </div>
        <button style={{ ...S.btn(), marginTop: 10 }} onClick={create}>Create rule</button>
      </div>
      {items.map(r => (
        <div key={r.id} style={S.card}>
          <div style={S.row}>
            <b>{r.name}</b>
            <span style={S.chip}>{r.trigger_display}</span>
            <span style={S.chip}>{r.audience === 'cohort' ? (r.cohort_label || 'cohort') : 'all'}</span>
            {r.trigger !== 'manual' && <span style={S.chip}>{r.offset_days}d</span>}
            <span style={{ ...S.badge(r.active ? '#16a34a' : '#6b7280') }}>{r.active ? 'active' : 'off'}</span>
            <span style={{ marginLeft: 'auto' }}>
              <button style={S.btn('#7c3aed')} onClick={() => sendNow(r.id)}>Send to audience now</button>{' '}
              <button style={S.ghost} onClick={() => toggle(r)}>{r.active ? 'Disable' : 'Enable'}</button>{' '}
              <button style={S.ghost} onClick={() => del(r.id)}>Delete</button>
            </span>
          </div>
          <div style={{ color: '#6b7280', fontSize: 13, marginTop: 4 }}>Template: {r.template_name}</div>
        </div>
      ))}
    </div>
  );
}

// ─────────────────────────── LOG ───────────────────────────
function Log({ onChange }) {
  const [items, setItems] = useState([]);
  const [status, setStatus] = useState('');
  const [channel, setChannel] = useState('');
  const load = useCallback(() => {
    const p = new URLSearchParams(); if (status) p.set('status', status); if (channel) p.set('channel', channel);
    axios.get(`${API}/scheduled/?${p}`, authHeader()).then(r => setItems(r.data)).catch(() => {});
  }, [status, channel]);
  useEffect(load, [load]);
  const act = async (id, verb) => { await axios.post(`${API}/scheduled/${id}/${verb}/`, {}, authHeader()); load(); onChange && onChange(); };
  return (
    <div>
      <div style={{ ...S.row, marginBottom: 12 }}>
        <select style={{ ...S.input, width: 160 }} value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">All statuses</option>{['pending', 'sent', 'failed', 'cancelled'].map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <select style={{ ...S.input, width: 140 }} value={channel} onChange={e => setChannel(e.target.value)}>
          <option value="">All channels</option><option value="email">Email</option><option value="sms">SMS</option>
        </select>
        <button style={S.ghost} onClick={load}>Refresh</button>
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr>{['Recipient', 'Chan', 'Status', 'Send at', 'Sent', ''].map(h => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
        <tbody>
          {items.map(m => (
            <tr key={m.id}>
              <td style={S.td}>{m.recipient}<div style={{ color: '#94a3b8', fontSize: 11 }}>{m.subject}</div></td>
              <td style={S.td}>{m.channel}</td>
              <td style={S.td}><span style={S.badge(STATUS_COLOR[m.status] || '#6b7280')}>{m.status}</span>
                {m.error ? <div style={{ color: '#dc2626', fontSize: 11 }} title={m.error}>{m.error.slice(0, 40)}…</div> : null}</td>
              <td style={S.td}>{new Date(m.send_at).toLocaleString()}</td>
              <td style={S.td}>{m.sent_at ? new Date(m.sent_at).toLocaleString() : '—'}</td>
              <td style={S.td}>
                {(m.status === 'pending' || m.status === 'failed') && <button style={S.ghost} onClick={() => act(m.id, 'send_now')}>Send now</button>}
                {m.status === 'pending' && <button style={S.ghost} onClick={() => act(m.id, 'cancel')}>Cancel</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {items.length === 0 && <div style={{ color: '#94a3b8', padding: 20, textAlign: 'center' }}>No messages.</div>}
    </div>
  );
}
