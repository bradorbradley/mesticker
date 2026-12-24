/** The owner's window talks to the app through this one function; main.mjs decides what's allowed. */
// eslint-disable-next-line @typescript-eslint/no-require-imports -- a sandboxed preload can't use import
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("booth", { call: (name, arg) => ipcRenderer.invoke("owner", name, arg) });
