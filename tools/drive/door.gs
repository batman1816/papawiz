/**
 * PapaWiz upload door.
 * Lets Claude put past papers into ONE folder of this Drive, "PapaWiz papers", and nothing else: it cannot open, change
 * or delete anything outside that folder. The key is not in this file, only its fingerprint, so the file is no secret.
 * To close the door: Deploy > Manage deployments > Archive. Or delete this project.
 */
const KEY = 'bbde0aec8e24818da732cffb90f358e96860b0f9bf2f98a92e320f04b7ef20f2';
const NAME = 'PapaWiz papers';

/** Press Run once: Google asks if this script may use your Drive. It makes the folder and lets the website read it. */
function start() {
  root_().setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  const s = info_();
  Logger.log('The door works. Drive space used: ' + Math.round(s.used / 1e8) / 10 + ' GB of ' + Math.round(s.limit / 1e8) / 10 + ' GB. Now press Deploy.');
}

function doPost(e) {
  let out;
  try {
    const q = JSON.parse(e.postData.contents);
    if (hash_(String(q.key)) !== KEY) throw new Error('wrong key');
    if (q.op === 'put') out = put_(q.files);
    else if (q.op === 'copy') out = copy_(q.files);
    else if (q.op === 'folders') out = folders_(q.paths);
    else if (q.op === 'list') out = list_(q.folder);
    else if (q.op === 'remove') out = remove_(q.ids);
    else out = info_();
  } catch (err) {
    out = { error: String((err && err.message) || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return ContentService.createTextOutput('papawiz upload door');
}

/** Our folder. Made the first time. */
function root_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('folder');
  if (id) return DriveApp.getFolderById(id);
  const made = DriveApp.createFolder(NAME);
  props.setProperty('folder', made.getId());
  return made;
}

function info_() {
  return { ok: true, used: DriveApp.getStorageUsed(), limit: DriveApp.getStorageLimit(), folder: root_().getId() };
}

/** ["Cambridge IGCSE/Physics (0625)"] -> { path: folder id }, made below our folder when missing. One call at a time. */
function folders_(paths) {
  const lock = LockService.getScriptLock();
  lock.waitLock(60000);
  try {
    const ids = {};
    paths.forEach(function (path) {
      let here = root_();
      path.split('/').filter(String).forEach(function (name) {
        const there = here.getFoldersByName(name);
        here = there.hasNext() ? there.next() : here.createFolder(name);
      });
      ids[path] = here.getId();
    });
    return { ids: ids };
  } finally {
    lock.releaseLock();
  }
}

/** [{ folder, name, type, data (base64) }] -> [{ name, id, size }] */
function put_(files) {
  return {
    files: files.map(function (f) {
      const file = ours_(f.folder).createFile(Utilities.newBlob(Utilities.base64Decode(f.data), f.type || 'application/pdf', f.name));
      return { name: f.name, id: file.getId(), size: file.getSize() };
    }),
  };
}

/** [{ id, folder, name }]: a copy of a file that is shared with everyone, for moving from one Drive to another. */
function copy_(files) {
  return {
    files: files.map(function (f) {
      const file = DriveApp.getFileById(f.id).makeCopy(f.name, ours_(f.folder));
      return { name: f.name, id: file.getId(), size: file.getSize() };
    }),
  };
}

/** What is in one of our folders, to check an upload. */
function list_(id) {
  const all = ours_(id).getFiles();
  const files = [];
  while (all.hasNext()) {
    const f = all.next();
    files.push({ name: f.getName(), id: f.getId(), size: f.getSize() });
  }
  return { files: files };
}

/** Into the bin (30 days), and only files that lie in one of our folders: for second copies after a broken upload. */
function remove_(ids) {
  return {
    removed: ids.map(function (id) {
      const file = DriveApp.getFileById(id);
      const parents = file.getParents();
      if (!parents.hasNext()) throw new Error('that file is not ours');
      ours_(parents.next().getId());
      file.setTrashed(true);
      return id;
    }),
  };
}

/** The folder with this id, only if it is our folder or below it. */
function ours_(id) {
  const root = root_();
  if (!id || id === root.getId()) return root;
  const cache = CacheService.getScriptCache();
  const folder = DriveApp.getFolderById(id);
  if (cache.get('in' + id)) return folder;
  let up = folder;
  for (let i = 0; i < 12; i++) {
    const parents = up.getParents();
    if (!parents.hasNext()) break;
    up = parents.next();
    if (up.getId() === root.getId()) {
      cache.put('in' + id, '1', 21600);
      return folder;
    }
  }
  throw new Error('that folder is not ours');
}

function hash_(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}
