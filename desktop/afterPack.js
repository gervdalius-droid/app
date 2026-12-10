// Windows: the icon and the name into the .exe (done here, so the build needs no Wine on Linux)
const path = require('path'), fs = require('fs');
exports.default = async function (ctx) {
  if (ctx.electronPlatformName !== 'win32') return;
  const ResEdit = await import('resedit'), PE = await import('pe-library');
  const exe = path.join(ctx.appOutDir, ctx.packager.appInfo.productFilename + '.exe');
  const file = fs.existsSync(exe) ? exe : path.join(ctx.appOutDir, 'DedesBaldai.exe');
  const data = fs.readFileSync(file);
  const pe = PE.NtExecutable.from(data, { ignoreCert: true });
  const res = PE.NtExecutableResource.from(pe);
  const ico = ResEdit.Data.IconFile.from(fs.readFileSync(path.join(__dirname, 'build', 'icon.ico')));
  const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
  const gid = groups.length ? groups[0].id : 1, lang = groups.length ? groups[0].lang : 1033;
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, gid, lang, ico.icons.map((i) => i.data));
  const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0];
  if (vi) {
    const v = ctx.packager.appInfo.version.split('.').map(Number);
    vi.setFileVersion(v[0], v[1], v[2], 0); vi.setProductVersion(v[0], v[1], v[2], 0);
    vi.setStringValues({ lang: 1033, codepage: 1200 }, { ProductName: 'Dėdės Baldai', FileDescription: 'Dėdės Baldai', CompanyName: 'Ričardo Gervinsko įmonė', LegalCopyright: '© 2026 Dėdės Baldai', OriginalFilename: path.basename(file), InternalName: 'DedesBaldai' });
    vi.outputToResourceEntries(res.entries);
  }
  res.outputResource(pe);
  fs.writeFileSync(file, Buffer.from(pe.generate()));
  console.log('  • windows exe: icon + name set →', path.basename(file));
};
