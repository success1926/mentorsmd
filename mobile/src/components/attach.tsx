import * as WebBrowser from "expo-web-browser";
import { useEffect, useRef, useState } from "react";
import { Alert, Pressable, View } from "react-native";
import { WebView } from "react-native-webview";
import { api, errorText, SITE, TRY_AGAIN } from "../lib/api";
import { useColors } from "../lib/theme";
import { Icon, Small, TT } from "./ui";

// Files in the app: opening the ones people shared, and adding one to a
// message or to logged work.

// ---------- opening ----------
// The website checks who is asking and gives a link that works for 5
// minutes (lib/storage.ts on the website).
export async function openFileAt(path: string) {
  try {
    const r = await api<{ url: string }>(`${path}${path.includes("?") ? "&" : "?"}link=1`);
    if (!/^https?:\/\//i.test(r?.url || "")) throw new Error("That file couldn’t be opened. Please try again.");
    await WebBrowser.openBrowserAsync(r.url);
  } catch (e) {
    Alert.alert("Couldn’t Open the File", errorText(e));
  }
}
export const openMessageFile = (messageId: string) => openFileAt(`/api/files/message/${encodeURIComponent(messageId)}`);
export const openWorkFile = (entryId: string) => openFileAt(`/api/files/hours/${encodeURIComponent(entryId)}`);

// A file, as a small card: tap to open it (or the x to take it off).
export function FileChip({ name, onOpen, onRemove, align = "flex-start" }: { name: string; onOpen?: () => void; onRemove?: () => void; align?: "flex-start" | "flex-end" | "center" }) {
  const c = useColors();
  const [busy, setBusy] = useState(false);
  const open = async () => {
    if (!onOpen || busy) return;
    setBusy(true);
    try { await onOpen(); } finally { setBusy(false); }
  };
  return (
    <View style={{ alignSelf: align, maxWidth: "80%", flexDirection: "row", alignItems: "center", borderRadius: 9, borderWidth: 1, borderColor: c.edge, backgroundColor: c.surface }}>
      <Pressable accessibilityRole={onOpen ? "button" : undefined} accessibilityLabel={onOpen ? `Open file ${name}` : `File ${name}`} disabled={!onOpen || busy} onPress={open}
        style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, minHeight: 44, flexShrink: 1, opacity: busy ? 0.5 : 1 }}>
        <Icon name="paperclip" size={16} color={c.primary} />
        <TT numberOfLines={1} style={{ fontSize: 14, flexShrink: 1 }}>{name}</TT>
      </Pressable>
      {onRemove ? <Pressable accessibilityRole="button" accessibilityLabel="Remove file" hitSlop={6} onPress={onRemove} style={{ paddingRight: 12, minHeight: 44, justifyContent: "center" }}><Icon name="x" size={16} color={c.muted} /></Pressable> : null}
    </View>
  );
}

// ---------- adding ----------
export type Attached = { path: string; name: string };

// The paperclip next to a message box.
export function AttachButton({ on, onPress, disabled }: { on?: boolean; onPress: () => void; disabled?: boolean }) {
  const c = useColors();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Attach a file" accessibilityState={{ expanded: !!on, disabled: !!disabled }} disabled={disabled} onPress={onPress}
      style={{ width: 44, height: 44, borderRadius: 9, borderWidth: 1, borderColor: on ? c.primary : c.edge, backgroundColor: c.surface, alignItems: "center", justifyContent: "center", opacity: disabled ? 0.5 : 1 }}>
      <Icon name="paperclip" size={18} color={on ? c.primary : c.ink} />
    </Pressable>
  );
}

const MAX = 10 * 1024 * 1024;
const TYPES = ["pdf", "doc", "docx", "txt", "rtf", "odt", "pages", "ppt", "pptx", "key", "xls", "xlsx", "csv", "png", "jpg", "jpeg", "gif", "webp", "heic"];

// "Choose a Photo or File". The button is a tiny web page, because the
// phone's own web view already offers Photo Library, Take Photo and Files;
// the app has no other picker built in. The website (asked by the app, with
// its sign-in) gives a one-time upload link for this file, and the page
// sends the file straight to storage with it. The page itself never has
// the sign-in, and is private (nothing kept). `onBusy` says when a file is
// on its way, so Send can wait for it.
export function AttachPicker({ target, onDone, onBusy }: { target: { conversationId: string } | { orderId: string }; onDone: (f: Attached) => void; onBusy?: (busy: boolean) => void }) {
  const c = useColors();
  const view = useRef<React.ComponentRef<typeof WebView>>(null);
  const picked = useRef<{ path: string; name: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const html = useRef(page(c)).current;
  const tell = useRef(onBusy);
  tell.current = onBusy;
  // Closed part way: nothing is on its way any more.
  useEffect(() => () => tell.current?.(false), []);
  const run = (js: string) => view.current?.injectJavaScript(`${js};true;`);

  const onMessage = async (text: string) => {
    let m: any;
    try { m = JSON.parse(text); } catch { return; }
    if (m.t === "picked") {
      setError(null);
      const name = String(m.name || "file").slice(0, 150);
      const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
      const no = !TYPES.includes(ext) ? "That file type isn’t supported. Try a PDF, Word doc, or photo." : m.size > MAX ? "File is too large (10MB max)." : !m.size ? "That file is empty." : "";
      if (no) { setError(no); run("reset()"); return; }
      tell.current?.(true);
      try {
        const r = await api<{ path: string; signedUrl: string }>("/api/upload", { body: { name, size: m.size, type: m.type, ...target }, late: TRY_AGAIN });
        picked.current = { path: r.path, name };
        run(`send(${JSON.stringify(r.signedUrl).replace(/</g, "\\u003c")})`);
      } catch (e) {
        tell.current?.(false);
        setError(errorText(e));
        run("reset()");
      }
    } else if (m.t === "sent" && picked.current) {
      const f = picked.current;
      picked.current = null;
      tell.current?.(false);
      onDone(f);
    } else if (m.t === "failed") {
      picked.current = null;
      tell.current?.(false);
      setError(m.status === 413 ? "File is too large (10MB max)." : "The upload didn’t finish. Please try again.");
    }
  };

  return (
    <View style={{ gap: 6 }}>
      <View style={{ height: 50 }}>
        <WebView ref={view} source={{ html, baseUrl: SITE }} incognito originWhitelist={["*"]} scrollEnabled={false} javaScriptEnabled allowFileAccess
          // The little page never goes anywhere else.
          onShouldStartLoadWithRequest={(r) => r.url === "about:blank" || r.url.replace(/\/$/, "") === SITE}
          onMessage={(e) => onMessage(e.nativeEvent.data)} style={{ backgroundColor: "transparent" }} />
      </View>
      {error ? <Small style={{ color: c.danger }}>{error}</Small> : <Small>PDF, Word or photo, up to 10MB.</Small>}
    </View>
  );
}

function page(c: { surface: string; edge: string; ink: string; primary: string }) {
  return `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1"><style>
*{box-sizing:border-box;margin:0}body{background:transparent;-webkit-user-select:none;user-select:none}
label{position:relative;overflow:hidden;display:flex;align-items:center;justify-content:center;height:48px;margin:1px;border:1px solid ${c.edge};border-radius:9px;background:${c.surface};color:${c.ink};font:600 16px -apple-system,Roboto,sans-serif}
input{position:absolute;inset:0;opacity:0;width:100%;height:100%;font-size:100px}
i{position:absolute;left:0;bottom:0;height:3px;width:0;background:${c.primary}}</style>
<label><span id="s" aria-live="polite">Choose a Photo or File</span><i id="b"></i><input id="f" type="file" aria-label="Choose a photo or file" accept="image/*,.pdf,.doc,.docx,.txt,.rtf,.odt,.pages,.ppt,.pptx,.key,.xls,.xlsx,.csv"></label>
<script>var f=document.getElementById("f"),s=document.getElementById("s"),b=document.getElementById("b"),file=null;
function say(o){window.ReactNativeWebView.postMessage(JSON.stringify(o))}
function reset(){file=null;f.value="";f.disabled=false;s.textContent="Choose a Photo or File";b.style.width=0}
f.onchange=function(){file=f.files[0];if(!file)return;f.disabled=true;s.textContent="Uploading…";say({t:"picked",name:file.name,size:file.size,type:file.type})};
function send(u){var d=new FormData();d.append("cacheControl","3600");d.append("",file);var x=new XMLHttpRequest();x.open("PUT",u);x.setRequestHeader("x-upsert","false");
x.upload.onprogress=function(e){if(e.lengthComputable)b.style.width=Math.round(e.loaded/e.total*100)+"%"};
x.onload=function(){if(x.status<300){say({t:"sent"})}else{say({t:"failed",status:x.status})}reset()};
x.timeout=300000;x.onerror=x.ontimeout=function(){say({t:"failed",status:0});reset()};x.send(d)}
</script>`;
}
