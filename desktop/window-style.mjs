// Keep native caption controls and the renderer on the same surface in every theme.
export function windowColors(dark) {
  return dark ? {background:'#11161c',foreground:'#edf3f7'} : {background:'#f3f6f8',foreground:'#1b2b36'};
}
export function windowFrame(dark,platform=process.platform) {
  const {background,foreground}=windowColors(dark);
  return {backgroundColor:background,...(platform === 'win32' ? {
    titleBarStyle:'hidden',
    titleBarOverlay:{color:background,symbolColor:foreground,height:56}
  } : {})};
}
export function updateWindowAppearance(win,dark,platform=process.platform) {
  if (!win || win.isDestroyed()) return;
  const {background,foreground}=windowColors(dark);
  win.setBackgroundColor(background);
  if (platform === 'win32') win.setTitleBarOverlay({color:background,symbolColor:foreground,height:56});
}
