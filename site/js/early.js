// Runs before the rest. If a file of this page did not arrive, for example over
// weak Wi-Fi, the page would stand still. So it loads again, and then says so.
(function () {
  document.documentElement.classList.add('js');
  // Whoever has begun gets another front page. Until it is there, the first one shall not flash up.
  try {
    if (/"(done|drills)":\{"/.test(localStorage.getItem('nodetorobot.v1') || ''))
      document.documentElement.classList.add('been');
  } catch (e) {
    /* no storage */
  }
  var KEY = 'n2r-again';
  var shown = false;
  function times() {
    try {
      return Number(sessionStorage.getItem(KEY)) || 0;
    } catch (e) {
      return 9;
    }
  }
  function note(n) {
    try {
      if (n) sessionStorage.setItem(KEY, String(n));
      else sessionStorage.removeItem(KEY);
    } catch (e) {
      /* no storage */
    }
  }
  function show() {
    if (shown) return;
    shown = true;
    var n = times();
    if (n < 2) {
      note(n + 1);
      setTimeout(
        function () {
          location.reload();
        },
        1500 * (n + 1),
      );
      return;
    }
    note(0);
    var box = document.createElement('div');
    box.className = 'early';
    box.setAttribute('role', 'alert');
    var p = document.createElement('p');
    p.textContent = 'A part of this page did not arrive. Your internet connection may be weak.';
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    b.textContent = 'Load it again';
    b.onclick = function () {
      location.reload();
    };
    box.appendChild(p);
    box.appendChild(b);
    document.body.insertBefore(box, document.body.firstChild);
  }
  addEventListener(
    'error',
    function (e) {
      var t = e.target;
      if (t && (t.tagName === 'SCRIPT' || t.rel === 'stylesheet')) show();
    },
    true,
  );
  addEventListener('load', function () {
    if (!shown) note(0);
  });
})();
