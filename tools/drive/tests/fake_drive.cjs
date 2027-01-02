// Runs door.gs against a pretend Drive, behind a web server that answers like Google: a redirect to where the result is.
//   node fake_drive.cjs <port> <fingerprint of the key> <share of answers that get lost, 0 to 1>
const http = require("http"), fs = require("fs"), crypto = require("crypto"), vm = require("vm");
const [port, print, lose] = [Number(process.argv[2]), process.argv[3], Number(process.argv[4] || 0)];
let n = 0, asked = 0;
const all = {}, props = {}, answers = {};
const it = (a) => { let i = 0; return { hasNext: () => i < a.length, next: () => a[i++] }; };
class Item {
  constructor(name, up, size) { this.id = "fake" + String(++n).padStart(20, "0"); Object.assign(this, { name, up, size, kids: [] }); all[this.id] = this; if (up) up.kids.push(this); }
  getId() { return this.id; } getName() { return this.name; } getSize() { return this.size; } getParents() { return it(this.up ? [this.up] : []); }
  getFoldersByName(x) { return it(this.kids.filter((k) => k.size === undefined && k.name === x)); } createFolder(x) { return new Item(x, this); }
  createFile(b) { const f = new Item(b.name, this, b.bytes.length); f.sha = crypto.createHash("sha256").update(b.bytes).digest("hex"); return f; }
  getFiles() { return it(this.kids.filter((k) => k.size !== undefined && !k.gone)); } setSharing() {} setTrashed(v) { this.gone = v; }
}
const mine = new Item("My Drive");
const g = {
  DriveApp: { Access: {}, Permission: {}, getStorageUsed: () => Object.values(all).reduce((a, f) => a + (f.size || 0), 0), getStorageLimit: () => 15e9, createFolder: (x) => mine.createFolder(x), getFolderById: (i) => { if (!all[i]) throw new Error("no such folder"); return all[i]; }, getFileById: (i) => all[i] },
  PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => (props[k] = v) }) },
  CacheService: { getScriptCache: () => ({ get: () => null, put() {} }) }, LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }, Logger: { log() {} },
  ContentService: { MimeType: { JSON: 1 }, createTextOutput: (t) => ({ t, setMimeType() { return this; } }) },
  Utilities: { DigestAlgorithm: { SHA_256: 1 }, Charset: { UTF_8: 1 }, computeDigest: (_, t) => [...crypto.createHash("sha256").update(t).digest()].map((b) => (b > 127 ? b - 256 : b)), base64Decode: (d) => Buffer.from(d, "base64"), newBlob: (bytes, type, name) => ({ bytes, type, name }) },
};
vm.createContext(g);
vm.runInContext(fs.readFileSync(__dirname + "/../door.gs", "utf8").replace(/const KEY = '[0-9a-f]+'/, `const KEY = '${print}'`), g);
g.start();
http.createServer((req, res) => {
  if (req.method === "GET") {
    if (req.url === "/all") return res.end(JSON.stringify(Object.values(all).filter((f) => f.size !== undefined && !f.gone).map((f) => ({ name: f.name, size: f.size, sha: f.sha, folder: f.up.name }))));
    res.setHeader("content-type", "application/json"); return res.end(answers[req.url.slice(6)] ?? "{}");
  }
  const parts = []; req.on("data", (d) => parts.push(d)).on("end", () => {
    const out = g.doPost({ postData: { contents: Buffer.concat(parts).toString() } }).t;
    asked++;
    if ((asked * 7919) % 100 < lose * 100) { res.statusCode = 500; res.setHeader("content-type", "text/html"); return res.end("<html>Sorry, unable to open the file at this time.</html>"); } // it was done, but nobody hears of it
    answers[asked] = out; res.writeHead(302, { location: "/echo/" + asked }); res.end();
  });
}).listen(port, () => console.log("ready"));
