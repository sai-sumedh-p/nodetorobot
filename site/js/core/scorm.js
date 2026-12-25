// A course as a package for the learning platform of a school: Moodle, Canvas,
// Blackboard, ILIAS and others read SCORM 1.2, a ZIP file with a list of its
// contents. The page inside shows the course in a frame and tells the platform
// which share of it is done. Nobody needs an account for that.
import { zip } from '../data/zip.js';

const xml = (s) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const manifest = (title, id) => `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="${id}" version="1.0"
  xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xsi:schemaLocation="http://www.imsproject.org/xsd/imscp_rootv1p1p2 imscp_rootv1p1p2.xsd http://www.adlnet.org/xsd/adlcp_rootv1p2 adlcp_rootv1p2.xsd">
  <metadata>
    <schema>ADL SCORM</schema>
    <schemaversion>1.2</schemaversion>
  </metadata>
  <organizations default="nodetorobot">
    <organization identifier="nodetorobot">
      <title>${xml(title)}</title>
      <item identifier="course" identifierref="page">
        <title>${xml(title)}</title>
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="page" type="webcontent" adlcp:scormtype="sco" href="index.html">
      <file href="index.html"/>
      <file href="platform.js"/>
    </resource>
  </resources>
</manifest>
`;

const page = (title, link) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${xml(title)}</title>
<style>
  html, body { margin: 0; height: 100%; }
  body { display: flex; flex-direction: column; font: 15px/1.4 system-ui, sans-serif; }
  p { margin: 0; padding: 8px 12px; background: #ffc21a; color: #1a1712; }
  a { color: inherit; font-weight: 700; }
  iframe { flex: 1; border: 0; min-height: 640px; }
</style>
</head>
<body>
<p><span id="say">Your progress is handed on to this platform.</span> <a href="${xml(link)}" target="_blank" rel="noopener">Open it in a window of its own</a></p>
<iframe id="course" src="${xml(link)}" title="${xml(title)}" allow="fullscreen; serial"></iframe>
<script src="platform.js"></script>
</body>
</html>
`;

/** The bridge between the frame and the platform. It runs on the pages of the platform. */
const bridge = (home) => `// Hands the share of the course that is done on to the learning platform.
(function () {
  var HOME = ${JSON.stringify(home)};
  function find(w) {
    for (var i = 0; w && i < 10; i++) {
      try { if (w.API) return w.API; } catch (e) { return null; }
      if (w.parent === w) return null;
      w = w.parent;
    }
    return null;
  }
  var api = find(window) || (window.opener && find(window.opener));
  if (!api) {
    document.getElementById('say').textContent = 'This page did not find a learning platform around it, so nothing is handed on.';
    return;
  }
  var open = String(api.LMSInitialize('')) === 'true';
  var best = Number(api.LMSGetValue('cmi.core.score.raw')) || 0;
  api.LMSSetValue('cmi.core.score.min', '0');
  api.LMSSetValue('cmi.core.score.max', '100');
  if (api.LMSGetValue('cmi.core.lesson_status') === 'not attempted') api.LMSSetValue('cmi.core.lesson_status', 'incomplete');
  api.LMSCommit('');
  addEventListener('message', function (e) {
    var x = e.data;
    if (e.origin !== HOME || !x || x.kind !== 'nodetorobot-course' || !(x.of > 0)) return;
    // What was reached once stays, even in another browser.
    best = Math.max(best, Math.min(100, Math.round((100 * x.done) / x.of)));
    api.LMSSetValue('cmi.core.score.raw', String(best));
    api.LMSSetValue('cmi.core.lesson_status', best === 100 ? 'completed' : 'incomplete');
    api.LMSCommit('');
    document.getElementById('say').textContent = 'Handed on to this platform: ' + best + ' %.';
  });
  addEventListener('pagehide', function () {
    if (open) api.LMSFinish('');
    open = false;
  });
})();
`;

/** link: the complete address of the course. Returns the bytes of the ZIP file. */
export function scorm(course, link) {
  const id = `nodetorobot-${[...link].reduce((n, c) => (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0, 7).toString(36)}`;
  return zip([
    { name: 'imsmanifest.xml', data: manifest(course.title, id) },
    { name: 'index.html', data: page(course.title, link) },
    { name: 'platform.js', data: bridge(new URL(link).origin) },
  ]);
}
