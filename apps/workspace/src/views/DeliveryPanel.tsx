import { useState } from "react";
import { connectDelivery, disconnectDelivery, isDeliveryConnected, signInDelivery } from "../services";

const KEY = "stackalign.deliveryUrl";
const saved = () => { try { return localStorage.getItem(KEY) ?? ""; } catch { return ""; } };

/** Connects the workspace to the StackAlign submission service (packages/mail-submission). The API token stays in memory only. */
export function DeliveryPanel() {
  const [url, setUrl] = useState(saved()); const [token, setToken] = useState("");
  const [user, setUser] = useState(""); const [pass, setPass] = useState("");
  const [connected, setConnected] = useState(isDeliveryConnected()); const [error, setError] = useState("");
  function connect() {
    setError("");
    try { connectDelivery({ baseUrl: url, token }); setConnected(true); try { localStorage.setItem(KEY, url); } catch { /* optional */ } setToken(""); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not connect"); }
  }
  async function signIn() {
    setError("");
    try { await signInDelivery(user, pass); setConnected(true); setPass(""); }
    catch (e) { setError(e instanceof Error ? e.message : "Sign-in failed"); }
  }
  return (
    <fieldset className="studio-attest">
      <legend>Delivery service {connected ? "(connected)" : "(not connected)"}</legend>
      <label>Username<input type="text" value={user} autoComplete="username" onChange={(e) => setUser(e.target.value)} /></label>
      <label>Password<input type="password" value={pass} autoComplete="current-password" onChange={(e) => setPass(e.target.value)} /></label>
      <button type="button" disabled={!user || !pass} onClick={() => void signIn()}>Sign in (this server)</button>
      <p className="hint">Or connect a separate service with an API token:</p>
      <label>Service URL<input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://mail.example.com" /></label>
      <label>API token<input type="password" value={token} autoComplete="off" onChange={(e) => setToken(e.target.value)} /></label>
      <button type="button" disabled={!url || !token} onClick={connect}>Connect</button>
      {connected && <button type="button" onClick={() => { disconnectDelivery(); setConnected(false); }}>Disconnect</button>}
      {error && <div className="error" role="alert">{error}</div>}
    </fieldset>
  );
}
