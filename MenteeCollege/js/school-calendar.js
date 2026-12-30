// 2027 School Calendar: two tabs, plus direct links such as
// calendar.html#pn, #na and #ma that open the right tab and scroll to it.
(function () {
    var tabs = Array.prototype.slice.call(document.querySelectorAll('.sc-tab'));
    if (!tabs.length) return;

    function panelOf(tab) { return document.getElementById(tab.getAttribute('aria-controls')); }

    function select(tab) {
        tabs.forEach(function (t) {
            var on = t === tab;
            t.setAttribute('aria-selected', String(on));
            t.tabIndex = on ? 0 : -1;
            panelOf(t).hidden = !on;
        });
    }

    function openFromHash() {
        var target = location.hash.length > 1 && document.getElementById(location.hash.slice(1));
        if (!target) return;
        tabs.forEach(function (t) {
            if (panelOf(t).contains(target)) {
                select(t);
                target.scrollIntoView();
            }
        });
    }

    tabs.forEach(function (tab, i) {
        tab.addEventListener('click', function () { select(tab); });
        tab.addEventListener('keydown', function (e) {
            if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
            e.preventDefault();
            var next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
            select(next);
            next.focus();
        });
    });

    select(tabs[0]);
    openFromHash();
    window.addEventListener('hashchange', openFromHash);
    window.addEventListener('load', openFromHash);
})();
