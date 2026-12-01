// The portal gate returns a document directly so an unauthorized navigation
// keeps its HTTP 403 status, even when the underlying page is static.
export const portalAccessDeniedDocument = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>Không có quyền truy cập | Go-Trail</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; min-height: 100dvh; display: flex; flex-direction: column; background: #f8f9fa;
      color: #212529; font: 1rem/1.5 system-ui, sans-serif; }
    header { padding: .875rem 1.25rem; background: #111; }
    header a { color: #febb02; font-size: 1.125rem; font-weight: 700; }
    main { flex: 1; display: grid; place-items: center; padding: 3rem 1.25rem; }
    section { max-width: 34rem; width: 100%; }
    h1 { margin: 0; font-size: clamp(1.5rem, 4vw, 2rem); line-height: 1.25; }
    p { margin: .75rem 0 1.5rem; color: #5c636a; }
    a { text-decoration: none; }
    a:focus-visible { outline: 2px solid currentColor; outline-offset: 4px; }
    .home { display: inline-flex; min-height: 44px; align-items: center; padding: .5rem 1rem;
      border-radius: 5px; background: #febb02; color: #111; font-size: .875rem; font-weight: 700; }
    .home:hover { background: #e5a800; }
  </style>
</head>
<body>
  <header><a href="/">Go-Trail</a></header>
  <main><section>
    <h1>Tài khoản này không có quyền truy cập</h1>
    <p>Trang yêu cầu quyền khác với tài khoản bạn đang đăng nhập.</p>
    <a href="/" class="home">Về trang chủ</a>
  </section></main>
</body>
</html>`;
