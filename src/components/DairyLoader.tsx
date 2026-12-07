// ===== DF LOADER HTML =====
export default function DairyLoader() {
  return (
    <div id="df-loader" suppressHydrationWarning role="status" aria-live="polite" aria-label="Loading farm data">
     <div className="df-card"><svg viewBox="0 0 400 200" aria-hidden="true">
      <rect width="400" height="200" fill="#d6ecf5"/>
      <g className="clouds" fill="#fff" opacity=".9"><ellipse cx="70" cy="34" rx="30" ry="10"/><ellipse cx="92" cy="28" rx="20" ry="9"/><ellipse cx="300" cy="52" rx="34" ry="10"/><ellipse cx="324" cy="45" rx="20" ry="9"/><ellipse cx="470" cy="30" rx="30" ry="10"/></g>
      <rect y="132" width="400" height="68" fill="#4f9a55"/>
      <g className="tufts" fill="none" stroke="#2f7a3f" strokeWidth="3" strokeLinecap="round">
        <path d={Array.from({ length: 11 }, (_, i) => `M${i * 48} 140l5-9l5 9l5-9l5 9`).join(" ")} />
      </g>
      <g transform="translate(96 4)" stroke="#1d2a22" strokeWidth="3" strokeLinejoin="round">
       <clipPath id="df-cow-body"><rect x="50" y="42" width="104" height="48" rx="22"/></clipPath>
       <g className="leg b"><rect x="78" y="86" width="11" height="42" rx="5" fill="#e4e4e4"/></g>
       <g className="leg"><rect x="140" y="86" width="11" height="42" rx="5" fill="#e4e4e4"/></g>
       <g className="cowbody">
        <g className="tail" fill="none"><path d="M54 52C36 56 34 74 38 92"/><ellipse cx="38" cy="96" rx="4" ry="8" fill="#2a2a2a"/></g>
        <rect x="50" y="42" width="104" height="48" rx="22" fill="#fff"/>
        <g clipPath="url(#df-cow-body)" stroke="none" fill="#2a2a2a"><ellipse cx="78" cy="56" rx="15" ry="10"/><ellipse cx="124" cy="78" rx="14" ry="10"/><ellipse cx="104" cy="46" rx="9" ry="6"/></g>
        <g className="leg"><rect x="62" y="86" width="11" height="42" rx="5" fill="#fff"/></g>
        <g className="leg b"><rect x="124" y="86" width="11" height="42" rx="5" fill="#fff"/></g>
        <path d="M160 36q-3-14 6-16" fill="none" stroke="#8a5a2b" strokeWidth="4" strokeLinecap="round"/>
        <rect x="148" y="34" width="48" height="38" rx="16" fill="#fff"/>
        <ellipse cx="154" cy="42" rx="10" ry="5" transform="rotate(-25 154 42)" fill="#f4b7b0"/>
        <rect x="172" y="52" width="24" height="20" rx="10" fill="#f4b7b0"/>
        <circle cx="180" cy="62" r="1.8" fill="#1d2a22" stroke="none"/><circle cx="189" cy="62" r="1.8" fill="#1d2a22" stroke="none"/>
        <circle cx="166" cy="48" r="3" fill="#1d2a22" stroke="none"/>
        <circle cx="150" cy="78" r="6" fill="#d9a441" strokeWidth="2.5"/>
       </g>
      </g>
     </svg></div>
     <div className="df-pct" id="df-pct" aria-hidden="true" suppressHydrationWarning>0%</div><div className="df-ur" lang="ur" dir="rtl">فارم کا ڈیٹا لوڈ ہو رہا ہے…</div><div className="df-en" lang="en" dir="ltr">Loading farm data…</div>
    </div>
  );
}
// ===== END LOADER HTML =====

declare global {
  interface Window {
    DFLoader?: { done(): void; start(): void };
  }
}

export function DairyLoaderScript() {
  return <script dangerouslySetInnerHTML={{ __html: loaderScript }} />;
}

// ===== DF LOADER JS =====
const loaderScript = `
(() => {
  const overlay = document.getElementById("df-loader");
  const percentage = document.getElementById("df-pct");
  const app = document.getElementById("df-app");
  let progress, finished, startedAt, frame, fallback, hideTimer;

  function paint() {
    const text = Math.round(progress) + "%";
    if (percentage.textContent !== text) percentage.textContent = text;
  }

  function done() {
    finished = true;
    clearTimeout(fallback);
  }

  function tick(now) {
    const ready = finished && now - startedAt >= 1500;
    progress += ((ready ? 100 : 88) - progress) * (ready ? 0.12 : 0.025);
    if (progress >= 99.5) progress = 100;
    paint();
    if (progress < 100) {
      frame = requestAnimationFrame(tick);
      return;
    }
    hideTimer = setTimeout(() => {
      overlay.classList.add("df-out");
      app.inert = false;
    }, 250);
  }

  function start() {
    cancelAnimationFrame(frame);
    clearTimeout(fallback);
    clearTimeout(hideTimer);
    startedAt = performance.now();
    finished = false;
    progress = 0;
    overlay.classList.remove("df-out");
    app.inert = true;
    paint();
    frame = requestAnimationFrame(tick);
    fallback = setTimeout(done, 9000);
  }

  window.DFLoader = { done, start };
  start();
})();
`;
// ===== END LOADER JS =====
