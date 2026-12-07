/* Click-to-play video (css/cg-trust.css). The page loads only the poster; the video file is requested after the click.
   After changing this file run: node .build-sources/bump-asset-version.mjs js/cg-video.js (README.md). */
document.addEventListener('click', function (e) {
  var btn = e.target.closest && e.target.closest('.cg-video-play');
  if (!btn) return;
  var v = document.createElement('video');
  v.src = btn.getAttribute('data-src');
  v.controls = v.autoplay = v.playsInline = true;
  btn.replaceWith(v);
  v.play().catch(function () {});
});
