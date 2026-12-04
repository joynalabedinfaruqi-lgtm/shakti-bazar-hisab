'use strict';
/*
 * Vercel serverless entry point.
 *
 * vercel.json rewrites every request that is not a static file in public/
 * to this function, and this module simply re-exports the app's request
 * handler (see server.js). The handler connects to PostgreSQL lazily on
 * the first API request when DATABASE_URL is set, so importing this file
 * has no side effects.
 */
module.exports = require('../server.js');
