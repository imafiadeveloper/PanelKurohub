// middleware.js — SepaxYt Access Restricted Gate

const SECRET_KEY = process.env.PANEL_SECRET || "CHAUDHARY786";
const COOKIE_NAME = "sx_access";
const TG_URL = "https://t.me/SepaxYt";

const RESTRICTED_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<meta name="theme-color" content="#00ff9d">
<title>SepaxYt | Restricted Access</title>
<link href="https://fonts.googleapis.com/css2?family=Orbitron:wght@600;800;900&display=swap" rel="stylesheet">
<style>
*{box-sizing:border-box;margin:0;padding:0;-webkit-tap-highlight-color:transparent}
body{
  font-family:'Orbitron',sans-serif;
  background:#020407;color:#f2fff9;
  min-height:100vh;display:flex;flex-direction:column;
  justify-content:center;align-items:center;
  padding:24px;text-align:center;cursor:pointer;overflow:hidden;
  background-image:
    linear-gradient(rgba(0,255,157,.055) 1px,transparent 1px),
    linear-gradient(90deg,rgba(0,229,255,.045) 1px,transparent 1px);
  background-size:40px 40px;
}
.radar{
  width:150px;height:150px;border-radius:50%;position:relative;
  display:flex;align-items:center;justify-content:center;
  margin-bottom:36px;
  box-shadow:0 0 60px rgba(0,229,255,.25),inset 0 0 40px rgba(0,255,157,.18);
  border:2px solid rgba(0,229,255,.45);
}
.radar::before{
  content:"";position:absolute;inset:18px;border-radius:50%;
  border:2px dashed rgba(0,255,157,.5);
  animation:spin 6s linear infinite;
}
.dot{
  width:18px;height:18px;border-radius:50%;
  background:#00e5ff;box-shadow:0 0 22px #00e5ff;
  animation:pulse 1.5s infinite;
}
@keyframes spin{to{transform:rotate(360deg)}}
@keyframes pulse{0%,100%{transform:scale(1);opacity:1}50%{transform:scale(.65);opacity:.4}}
h1{
  font-size:34px;font-weight:900;letter-spacing:7px;
  background:linear-gradient(90deg,#00ff9d,#00e5ff);
  -webkit-background-clip:text;background-clip:text;color:transparent;
  filter:drop-shadow(0 0 18px rgba(0,229,255,.45));
}
.sub{
  margin-top:16px;font-size:15px;font-weight:700;
  letter-spacing:5px;color:#ff2e63;
  text-shadow:0 0 16px rgba(255,46,99,.5);
}
.hint{
  margin-top:34px;font-size:12px;letter-spacing:3px;
  color:#b2c4cf;line-height:1.9;
}
</style>
</head>
<body onclick="location.href='${TG_URL}'">
  <div class="radar"><div class="dot"></div></div>
  <h1>SEPAXYT</h1>
  <div class="sub">ACCESS RESTRICTED</div>
  <div class="hint">[ CLICK ANYWHERE TO<br>MESSAGE ADMIN ]</div>
</body>
</html>`;

export const config = {
  matcher: ["/((?!api|connect|_next/static|_next/image|favicon.ico).*)"],
};

export default function middleware(request) {
  const url = new URL(request.url);
  const path = url.pathname;

  // API aur /connect ko hamesha allow rakho
  if (path.startsWith("/api") || path.startsWith("/connect")) {
    return;
  }

  // Agar URL me secret key hai to cookie set karke redirect karo
  const key = url.searchParams.get("key");
  if (key === SECRET_KEY) {
    url.searchParams.delete("key");
    return new Response(null, {
      status: 302,
      headers: {
        Location: url.pathname + url.search,
        "Set-Cookie": `${COOKIE_NAME}=${SECRET_KEY}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`,
      },
    });
  }

  // Check cookie
  const cookieHeader = request.headers.get("cookie") || "";
  const hasAccess = cookieHeader.includes(`${COOKIE_NAME}=${SECRET_KEY}`);
  if (hasAccess) {
    return;
  }

  // Baaki sabko Restricted Access page dikhao
  return new Response(RESTRICTED_HTML, {
    status: 403,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}
