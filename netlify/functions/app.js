'use strict';
/*
 * Netlify Function entry point.
 *
 * netlify.toml rewrites /api/* to this function; every other path is a
 * static file in public/ and is served directly by Netlify's CDN (the
 * redirects are not forced, so existing files always win). Netlify's
 * (event, context) signature differs from the app's Node (req, res)
 * handler exported by server.js, so this module is only an adapter:
 * it builds a Node-style request stream and response object, runs the
 * shared handler unchanged, and translates the captured response back
 * into a Netlify result. No app logic lives here.
 *
 * The handler connects to PostgreSQL lazily on the first API request
 * when DATABASE_URL is set, so importing this file has no side effects
 * and never crashes when DATABASE_URL is absent.
 */
const { Readable } = require('node:stream');
const appHandler = require('../../server.js');

const FN_PREFIX = '/.netlify/functions/app';

function requestPath(event) {
  let p = event.path || '/';
  // Reached via the /api/* rewrite, the event path is either the original
  // path (/api/...) or the function invocation path
  // (/.netlify/functions/app/api/...). Normalize the latter so the app
  // always sees the original route.
  if (p.startsWith(FN_PREFIX)) p = p.slice(FN_PREFIX.length) || '/';
  return p;
}

function requestQuery(event) {
  if (event.rawQuery) return event.rawQuery;
  const parts = [];
  const mv = event.multiValueQueryStringParameters;
  if (mv) {
    for (const [k, vals] of Object.entries(mv)) {
      for (const v of vals || []) parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
    }
  } else if (event.queryStringParameters) {
    for (const [k, v] of Object.entries(event.queryStringParameters)) {
      parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
    }
  }
  return parts.join('&');
}

class MockResponse {
  constructor() {
    this.statusCode = 200;
    this.headers = {};
    this.chunks = [];
    this.headersSent = false;
    this.finished = false;
  }
  writeHead(code, headers) {
    this.statusCode = code;
    if (headers) for (const [k, v] of Object.entries(headers)) this.setHeader(k, v);
    this.headersSent = true;
    return this;
  }
  setHeader(name, value) { this.headers[String(name).toLowerCase()] = value; }
  getHeader(name) { return this.headers[String(name).toLowerCase()]; }
  removeHeader(name) { delete this.headers[String(name).toLowerCase()]; }
  write(chunk) {
    if (chunk != null) this.chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    return true;
  }
  end(chunk) {
    if (chunk != null) this.write(chunk);
    this.finished = true;
    return this;
  }
}

exports.handler = async (event) => {
  const query = requestQuery(event);
  const url = requestPath(event) + (query ? `?${query}` : '');

  const headers = {};
  for (const [k, v] of Object.entries(event.headers || {})) headers[k.toLowerCase()] = v;
  if (event.multiValueHeaders) {
    for (const [k, vals] of Object.entries(event.multiValueHeaders)) {
      if (vals && vals.length) headers[k.toLowerCase()] = vals.join(k.toLowerCase() === 'cookie' ? '; ' : ', ');
    }
  }

  const bodyBuf = event.body
    ? (event.isBase64Encoded ? Buffer.from(event.body, 'base64') : Buffer.from(event.body, 'utf8'))
    : Buffer.alloc(0);

  const req = new Readable({ read() {} });
  req.method = event.httpMethod || 'GET';
  req.url = url;
  req.headers = headers;
  if (bodyBuf.length) req.push(bodyBuf);
  req.push(null);

  const res = new MockResponse();
  await appHandler(req, res);
  if (!res.finished) res.end();

  const buf = Buffer.concat(res.chunks);
  const outHeaders = { ...res.headers };
  const multiValueHeaders = {};
  // Cookies are only reliable on Netlify when sent as multiValueHeaders.
  if (outHeaders['set-cookie'] != null) {
    const sc = outHeaders['set-cookie'];
    multiValueHeaders['set-cookie'] = Array.isArray(sc) ? sc : [sc];
    delete outHeaders['set-cookie'];
  }
  const ct = String(outHeaders['content-type'] || '');
  const isText = ct === '' || /^(text\/|application\/(json|javascript|xml)|image\/svg)/.test(ct);
  return {
    statusCode: res.statusCode,
    headers: outHeaders,
    multiValueHeaders,
    body: isText ? buf.toString('utf8') : buf.toString('base64'),
    isBase64Encoded: !isText
  };
};
