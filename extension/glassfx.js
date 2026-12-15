/*!
 * Infotray glass border
 * A glass-look border on a field that has just received a value.
 *
 * Cost model, on purpose:
 *  - it is a static picture: one ring and one glow, painted once
 *  - the only animation is a short opacity fade in and out (compositor, no main-thread work)
 *  - no filter, no backdrop-filter, no loop, no timers running per frame
 *  - nothing is added to the page's own DOM: one closed shadow root, removed when the effect ends
 *  - one effect at a time; a new drop replaces the one still showing
 *
 * Usage: GlassFx.play(fieldElement, { duration: 2400 })
 *        GlassFx.play(fieldElement, { duration: 2400, shine: true })   // optional: one highlight lap, transform only
 */
(function (global) {
  'use strict';

  var live = null;

  var CSS = [
    ':host{all:initial}',
    '*{box-sizing:border-box}',
    '.fx,.fx *{position:absolute;pointer-events:none}',
    '.fx{inset:0;border-radius:var(--r);opacity:0}',
    '.dark{--c1:150,215,255;--c2:255,255,255;--c3:255,214,160;--hc:150,205,255;--sh:0}',
    '.light{--c1:70,140,230;--c2:100,115,140;--c3:230,140,80;--hc:60,100,170;--sh:.34}',
    '.halo{inset:0;border-radius:var(--r);box-shadow:0 0 0 1px rgba(var(--c2),.3),0 0 26px rgba(var(--hc),.5),0 0 68px rgba(var(--hc),.22),0 12px 28px rgba(0,0,0,.28),inset 0 0 18px rgba(var(--c2),.16),inset 0 1px 0 rgba(var(--c2),.5)}',
    '.rw{inset:-3px;border-radius:calc(var(--r) + 3px);padding:3.4px;-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);mask-composite:exclude}',
    '.ring{inset:0;background:linear-gradient(125deg,rgba(var(--c1),.7),rgba(var(--c2),.22) 30%,rgba(var(--c2),.14) 62%,rgba(var(--c3),.6)),linear-gradient(rgba(10,20,40,calc(var(--sh)*.55)),rgba(10,20,40,calc(var(--sh)*.55)))}',
    '.spec{left:50%;top:50%;width:var(--d);height:var(--d);margin:calc(var(--d) / -2) 0 0 calc(var(--d) / -2);background:conic-gradient(from 20deg,rgba(255,255,255,0) 0deg,rgba(255,255,255,.98) 34deg,rgba(255,255,255,0) 82deg,rgba(255,255,255,0) 180deg,rgba(255,255,255,.62) 214deg,rgba(255,255,255,0) 262deg)}'
  ].join('');

  function tone(el) {
    for (var n = el; n && n.nodeType === 1; n = n.parentElement) {
      var m = getComputedStyle(n).backgroundColor.match(/rgba?\(([^)]+)\)/);
      if (m) {
        var p = m[1].split(',').map(parseFloat);
        if ((p.length > 3 ? p[3] : 1) > 0.4) {
          return (0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2]) / 255 < 0.5 ? 'dark' : 'light';
        }
      }
    }
    return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function cancel() {
    if (live) live.cancel();
  }

  function play(field, o) {
    o = o || {};
    cancel();
    if (!field || !field.isConnected || document.hidden) return null;
    var rect = field.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;

    var cs = getComputedStyle(field);
    var r = Math.min(Math.max(parseFloat(cs.borderTopLeftRadius) || 0, parseFloat(cs.borderTopRightRadius) || 0), rect.height / 2);
    var T = o.duration || 2400;
    var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    var d = Math.min(Math.ceil(Math.hypot(rect.width, rect.height)) + 12, 1000);

    var host = document.createElement('div');
    host.setAttribute('data-infotray-fx', '');
    host.style.cssText = 'position:fixed;left:' + rect.left + 'px;top:' + rect.top + 'px;width:' + rect.width + 'px;height:' + rect.height + 'px;pointer-events:none;z-index:2147483646;contain:layout style';
    var root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = '<style>' + CSS + '</style><div class="fx ' + (o.tone || tone(field)) + '" style="--r:' + r + 'px;--d:' + d + 'px">'
      + '<div class="halo"></div>'
      + '<div class="rw"><i class="ring"></i><i class="spec"></i></div>'
      + '</div>';
    document.documentElement.appendChild(host);

    var anims = [];
    var tIn = reduce ? 0 : Math.min(140, T * .1) / T, tOut = reduce ? 0 : Math.min(280, T * .2) / T;
    anims.push(root.querySelector('.fx').animate([
      { offset: 0, opacity: reduce ? 1 : 0, easing: 'ease-out' },
      { offset: tIn, opacity: 1 },
      { offset: 1 - tOut, opacity: 1, easing: 'ease-in' },
      { offset: 1, opacity: reduce ? 1 : 0 }
    ], { duration: T, fill: 'both', easing: 'linear' }));
    if (o.shine && !reduce) {
      anims.push(root.querySelector('.spec').animate([
        { transform: 'rotate(0deg)' }, { transform: 'rotate(380deg)' }
      ], { duration: T, fill: 'both', easing: 'cubic-bezier(.4,0,.2,1)' }));
    }

    function place() {
      var b = field.getBoundingClientRect();
      host.style.left = b.left + 'px'; host.style.top = b.top + 'px';
      host.style.width = b.width + 'px'; host.style.height = b.height + 'px';
    }
    addEventListener('scroll', place, { capture: true, passive: true });
    addEventListener('resize', place, { passive: true });

    var ctl = {
      anims: anims, T: T, done: false,
      cancel: function () {
        if (ctl.done) return;
        ctl.done = true;
        removeEventListener('scroll', place, true);
        removeEventListener('resize', place);
        anims.forEach(function (a) { try { a.cancel(); } catch (e) {} });
        host.remove();
        if (live === ctl) live = null;
      }
    };
    live = ctl;
    Promise.all(anims.map(function (a) { return a.finished; })).then(ctl.cancel, function () {});
    return ctl;
  }

  global.GlassFx = { play: play, cancel: cancel };
})(window);
