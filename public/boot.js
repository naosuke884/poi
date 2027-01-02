// インラインにしないのは CSP (public/_headers の script-src 'self') に引っかかるため
try {
  // Worker の転送に任せないのは、ホーム画面に追加した後などは Service Worker が / を返し、Worker を通らないため
  if (location.pathname === "/" && localStorage.getItem("poi:session:v1")) {
    location.replace("/board" + location.search);
  }
} catch (e) {}
