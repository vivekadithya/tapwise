/** Load a same-origin test or registration module without modifying a core entry point.
 * Module may export run(root) or register(root), optionally asynchronous. */
try {
 const path = new URL(location.href).searchParams.get('module');
 const target = new URL(path,location.origin);
 if (!path || target.origin !== location.origin || !/^\/(?:tests|src)\/[A-Za-z0-9_./-]+\.mjs$/.test(target.pathname) || target.pathname.includes('..')) throw new Error('A same-origin module is required');
 const module = await import(target.href);
 const run = module.run || module.register;
 if (typeof run !== 'function') throw new Error('Module must export run or register');
 await run(document.querySelector('#app'));
 window.fixtureResult = 'ok';
} catch (error) { window.fixtureResult = String(error.stack || error); }
