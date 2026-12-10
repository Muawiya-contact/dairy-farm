type PortraitPalette = {
  backdrop: string;
  shirt: string;
  skin: string;
  hair: string;
  scarf?: string;
};

const palettes: PortraitPalette[] = [
  { backdrop: "#dfeadd", shirt: "#2f7040", skin: "#9c6d4d", hair: "#2d2622", scarf: "#f8f0d7" },
  { backdrop: "#f7ebce", shirt: "#466b8d", skin: "#b57d59", hair: "#322925" },
  { backdrop: "#e1ebf4", shirt: "#8b6714", skin: "#875a3d", hair: "#2d2522" },
  { backdrop: "#eee4f3", shirt: "#6a4b82", skin: "#b07c58", hair: "#302622", scarf: "#f7efe0" },
  { backdrop: "#ece9df", shirt: "#ad4039", skin: "#9c6d4d", hair: "#302622" },
];

function paletteFor(name: string): PortraitPalette {
  const number = [...name].reduce((total, character) => total + character.charCodeAt(0), 0);
  return palettes[number % palettes.length];
}

/** A clearly illustrative fallback — it is never stored as a worker's real photo. */
export function WorkerDemoPortrait({ name }: { name: string }) {
  const palette = paletteFor(name);
  return <svg viewBox="0 0 320 240" role="img" aria-label={`${name} ka demo portrait`} className="h-full w-full" preserveAspectRatio="xMidYMid slice">
    <rect width="320" height="240" fill={palette.backdrop} />
    <circle cx="160" cy="93" r="43" fill={palette.skin} />
    <path d="M116 91c0-32 19-52 44-52s44 20 44 52c-11-14-29-21-44-21s-33 7-44 21Z" fill={palette.hair} />
    {palette.scarf && <path d="M116 76c16-24 72-24 88 0l-6 11h-76Z" fill={palette.scarf} />}
    <path d="M148 130h24v22h-24z" fill={palette.skin} />
    <path d="M62 240c4-58 44-92 98-92s94 34 98 92Z" fill={palette.shirt} />
    <path d="M127 166c9 10 20 15 33 15s24-5 33-15l9 13c-13 16-27 24-42 24s-29-8-42-24Z" fill="rgba(255,255,255,.12)" />
  </svg>;
}
