// 최소 CDP 클라이언트와 Chromium 실행기 (Node 22+ 전역 WebSocket, 외부 패키지 없음)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { findChromium } from '../lib/chromium.mjs';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launch({ extPath, profile, port, headless = true, extraArgs = [] }) {
  fs.rmSync(profile, { recursive: true, force: true });
  fs.mkdirSync(profile, { recursive: true });
  const args = [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    `--load-extension=${extPath}`,
    `--disable-extensions-except=${extPath}`,
    '--no-first-run', '--no-default-browser-check',
    '--disable-features=Translate,MediaRouter',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--window-size=1280,900',
    ...(headless ? ['--headless=new'] : []),
    ...extraArgs,
    'about:blank'
  ];
  const proc = spawn(findChromium(), args, { stdio: 'ignore', detached: false });
  let ver = null;
  for (let i = 0; i < 100 && !ver; i++) {
    try { ver = await getJson(`http://127.0.0.1:${port}/json/version`); } catch (_) { await sleep(150); }
  }
  if (!ver) { proc.kill(); throw new Error('Chromium 디버깅 포트에 연결하지 못했습니다'); }
  const cdp = new CDP(ver.webSocketDebuggerUrl);
  await cdp.open();
  return { proc, cdp };
}

export function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let s = '';
      res.on('data', (d) => (s += d));
      res.on('end', () => { try { resolve(JSON.parse(s)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}

export class CDP {
  constructor(url) { this.url = url; this.id = 0; this.pending = new Map(); this.handlers = []; }
  open() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.url);
      this.ws.onopen = () => resolve();
      this.ws.onerror = (e) => reject(e);
      this.ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve: ok, reject: bad, method } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) bad(new Error(method + ': ' + msg.error.message + (msg.error.data ? ' ' + msg.error.data : '')));
          else ok(msg.result);
        } else if (msg.method) {
          for (const h of this.handlers) h(msg);
        }
      };
    });
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify(payload));
    });
  }
  on(fn) { this.handlers.push(fn); return () => { this.handlers = this.handlers.filter((h) => h !== fn); }; }
  close() { try { this.ws.close(); } catch (_) {} }
}
