// xl-label.js — draws a reportlist LABEL cell range in the browser, the way
// Excel prints it (fit to one page, centred): column widths, row heights,
// merged cells, fonts, alignment, rotation, shrink-to-fit, borders, fills,
// the drill drawing (DrawingML shapes), embedded pictures and the QR codes
// that the sheet builds with =IMAGE("…quickchart.io/qr?text=…").
// Output: a canvas at the label's size (default 99 × 50 mm, 8 dots/mm).
(function(){
  'use strict';
  var NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  var NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  var NS_XDR = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing';
  var NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
  var EMU_PX = 9525;            // EMU per pixel at 96 dpi
  var FONT_STACK = ', Calibri, Carlito, "Segoe UI", Arial, sans-serif';

  function dec(u8){ return new TextDecoder().decode(u8); }
  function xml(u8){ return new DOMParser().parseFromString(dec(u8), 'application/xml'); }
  function kids(el, name, ns){ var o=[]; if(!el) return o; for(var c=el.firstElementChild;c;c=c.nextElementSibling){ if(c.localName===name && (!ns||c.namespaceURI===ns)) o.push(c); } return o; }
  function kid(el, name, ns){ return kids(el, name, ns)[0]||null; }
  function deep(el, name){ if(!el) return null; var l=el.getElementsByTagNameNS('*', name); return l.length?l[0]:null; }
  function deepAll(el, name){ return el ? Array.prototype.slice.call(el.getElementsByTagNameNS('*', name)) : []; }
  function colIdx(s){ var n=0; for(var i=0;i<s.length;i++) n=n*26+s.charCodeAt(i)-64; return n-1; }
  function parseRef(ref){ var m=/^\$?([A-Z]+)\$?(\d+)$/.exec(ref.trim()); return m?{c:colIdx(m[1]), r:parseInt(m[2],10)-1}:null; }
  function parseRange(rg){ var p=rg.replace(/^.*!/,'').split(':'); var a=parseRef(p[0]), b=parseRef(p[1]||p[0]); return {c0:Math.min(a.c,b.c), r0:Math.min(a.r,b.r), c1:Math.max(a.c,b.c), r1:Math.max(a.r,b.r)}; }
  function resolvePath(base, target){
    if(target.charAt(0)==='/') return target.slice(1);
    var parts=base.split('/'); parts.pop();
    target.split('/').forEach(function(s){ if(s==='..') parts.pop(); else if(s!=='.') parts.push(s); });
    return parts.join('/');
  }
  function relsOf(files, path){
    var p=path.split('/'), f=p.pop(), rp=p.concat(['_rels', f+'.rels']).join('/'), out={};
    if(!files[rp]) return out;
    deepAll(xml(files[rp]), 'Relationship').forEach(function(r){ out[r.getAttribute('Id')]={target:resolvePath(path, r.getAttribute('Target')), mode:r.getAttribute('TargetMode')}; });
    return out;
  }

  // ── colours ─────────────────────────────────────────────────
  var INDEXED=['000000','FFFFFF','FF0000','00FF00','0000FF','FFFF00','FF00FF','00FFFF','000000','FFFFFF','FF0000','00FF00','0000FF','FFFF00','FF00FF','00FFFF','800000','008000','000080','808000','800080','008080','C0C0C0','808080','9999FF','993366','FFFFCC','CCFFFF','660066','FF8080','0066CC','CCCCFF','000080','FF00FF','FFFF00','00FFFF','800080','800000','008080','0000FF','00CCFF','CCFFFF','CCFFCC','FFFF99','99CCFF','FF99CC','CC99FF','FFCC99','3366FF','33CCCC','99CC00','FFCC00','FF9900','FF6600','666699','969696','003366','339966','003300','333300','993300','993366','333399','333333'];
  function tint(hex, t){
    if(!t) return hex;
    var r=parseInt(hex.substr(0,2),16), g=parseInt(hex.substr(2,2),16), b=parseInt(hex.substr(4,2),16);
    function f(v){ return Math.round(t<0 ? v*(1+t) : v+(255-v)*t); }
    return [f(r),f(g),f(b)].map(function(v){ return ('0'+Math.max(0,Math.min(255,v)).toString(16)).slice(-2); }).join('');
  }
  function colorOf(el, theme, dflt){
    if(!el) return dflt;
    if(el.getAttribute('auto')==='1') return dflt;
    var rgb=el.getAttribute('rgb'), t=parseFloat(el.getAttribute('tint')||'0');
    if(rgb) return '#'+tint(rgb.slice(-6), t);
    var th=el.getAttribute('theme');
    if(th!=null){ var h=theme[parseInt(th,10)]; if(h) return '#'+tint(h, t); }
    var ix=el.getAttribute('indexed');
    if(ix!=null){ ix=parseInt(ix,10); if(ix===64) return dflt||'#000000'; if(ix===65) return '#FFFFFF'; if(INDEXED[ix]) return '#'+tint(INDEXED[ix], t); }
    return dflt;
  }
  function readTheme(files, wbPath){
    // Excel theme colour index order: lt1, dk1, lt2, dk2, accent1..6, hlink, folHlink
    var th=['FFFFFF','000000','E7E6E6','44546A','4472C4','ED7D31','A5A5A5','FFC000','5B9BD5','70AD47','0563C1','954F72'];
    var rels=relsOf(files, wbPath), path=null;
    Object.keys(rels).forEach(function(k){ if(/theme/.test(rels[k].target)) path=rels[k].target; });
    if(!path||!files[path]) return th;
    var cs=deep(xml(files[path]), 'clrScheme'); if(!cs) return th;
    function val(n){ var e=kid(cs, n, NS_A); if(!e) return null; var c=e.firstElementChild; if(!c) return null; return c.getAttribute('lastClr')||c.getAttribute('val'); }
    var names=['lt1','dk1','lt2','dk2','accent1','accent2','accent3','accent4','accent5','accent6','hlink','folHlink'];
    names.forEach(function(n,i){ var v=val(n); if(v&&/^[0-9A-F]{6}$/i.test(v)) th[i]=v; });
    return th;
  }

  // ── styles ──────────────────────────────────────────────────
  function readStyles(files, wbPath, theme){
    var rels=relsOf(files, wbPath), path=null;
    Object.keys(rels).forEach(function(k){ if(/styles\.xml$/.test(rels[k].target)) path=rels[k].target; });
    var st={fonts:[], fills:[], borders:[], xfs:[]};
    if(!path||!files[path]) return st;
    var d=xml(files[path]).documentElement;
    kids(kid(d,'fonts'),'font').forEach(function(f){
      var sz=kid(f,'sz'), nm=kid(f,'name'), u=kid(f,'u');
      st.fonts.push({size:sz?parseFloat(sz.getAttribute('val')):11, name:nm?nm.getAttribute('val'):'Calibri',
        bold:!!kid(f,'b') && (kid(f,'b').getAttribute('val')!=='0'), italic:!!kid(f,'i') && (kid(f,'i').getAttribute('val')!=='0'),
        underline:u?(u.getAttribute('val')||'single'):'', strike:!!kid(f,'strike'),
        color:colorOf(kid(f,'color'), theme, '#000000')});
    });
    kids(kid(d,'fills'),'fill').forEach(function(f){
      var p=kid(f,'patternFill');
      if(p && p.getAttribute('patternType') && p.getAttribute('patternType')!=='none'){
        var fg=colorOf(kid(p,'fgColor'), theme, null), bg=colorOf(kid(p,'bgColor'), theme, null);
        st.fills.push(p.getAttribute('patternType')==='solid' ? (fg||'#000000') : (fg||bg||null));
      } else st.fills.push(null);
    });
    kids(kid(d,'borders'),'border').forEach(function(b){
      var o={};
      ['left','right','top','bottom'].forEach(function(s){
        var e=kid(b,s); var sty=e&&e.getAttribute('style');
        o[s]=sty?{style:sty, color:colorOf(kid(e,'color'), theme, '#000000')}:null;
      });
      st.borders.push(o);
    });
    kids(kid(d,'cellXfs'),'xf').forEach(function(x){
      var a=kid(x,'alignment')||null;
      st.xfs.push({font:parseInt(x.getAttribute('fontId')||'0',10), fill:parseInt(x.getAttribute('fillId')||'0',10),
        border:parseInt(x.getAttribute('borderId')||'0',10), numFmt:parseInt(x.getAttribute('numFmtId')||'0',10),
        h:a?(a.getAttribute('horizontal')||'general'):'general', v:a?(a.getAttribute('vertical')||'bottom'):'bottom',
        wrap:!!(a&&a.getAttribute('wrapText')==='1'), shrink:!!(a&&a.getAttribute('shrinkToFit')==='1'),
        rot:a?parseInt(a.getAttribute('textRotation')||'0',10):0, indent:a?parseInt(a.getAttribute('indent')||'0',10):0});
    });
    return st;
  }

  // ── workbook ────────────────────────────────────────────────
  var _cache={};   // key → parsed workbook (files + shared bits)
  async function openWorkbook(buf, key){
    if(key && _cache[key]) return _cache[key];
    var files=await window.XLSX.files(buf);
    var wbPath=Object.keys(files).find(function(k){ return /^xl\/workbook[^/]*\.xml$/.test(k); }) || 'xl/workbook.xml';
    var theme=readTheme(files, wbPath);
    var ss=[], ssPath=null, rels=relsOf(files, wbPath);
    Object.keys(rels).forEach(function(k){ if(/sharedStrings\.xml$/.test(rels[k].target)) ssPath=rels[k].target; });
    if(ssPath&&files[ssPath]) kids(xml(files[ssPath]).documentElement,'si').forEach(function(si){
      ss.push(deepAll(si,'t').filter(function(t){ return t.parentNode.localName!=='rPh'; }).map(function(t){ return t.textContent; }).join(''));
    });
    var sheets={};
    deepAll(xml(files[wbPath]),'sheet').forEach(function(s){ var rid=s.getAttributeNS(NS_R,'id')||s.getAttribute('r:id'); if(rels[rid]) sheets[s.getAttribute('name')]=rels[rid].target; });
    var wb={files:files, theme:theme, ss:ss, sheets:sheets, styles:readStyles(files, wbPath, theme), parsed:{}, img:{}};
    if(key){ _cache[key]=wb; var ks=Object.keys(_cache); if(ks.length>4) delete _cache[ks[0]]; }
    return wb;
  }

  function colPx(w, mdw){ return Math.floor(((256*w + Math.floor(128/mdw))/256)*mdw); }

  function parseSheet(wb, name){
    if(wb.parsed[name]) return wb.parsed[name];
    var path=wb.sheets[name]; if(!path||!wb.files[path]) throw new Error('Sheet not found: '+name);
    var d=xml(wb.files[path]).documentElement, MDW=7;
    var fmt=kid(d,'sheetFormatPr');
    var defColW=fmt&&fmt.getAttribute('defaultColWidth')?parseFloat(fmt.getAttribute('defaultColWidth')):(fmt&&fmt.getAttribute('baseColWidth')?parseFloat(fmt.getAttribute('baseColWidth'))+0.71:8.43);
    var defRowH=fmt&&fmt.getAttribute('defaultRowHeight')?parseFloat(fmt.getAttribute('defaultRowHeight')):15;
    var cols=[];   // {min,max,px,hidden,style}
    kids(kid(d,'cols'),'col').forEach(function(c){
      cols.push({min:parseInt(c.getAttribute('min'),10)-1, max:parseInt(c.getAttribute('max'),10)-1,
        px:c.getAttribute('width')?colPx(parseFloat(c.getAttribute('width')),MDW):colPx(defColW,MDW),
        hidden:c.getAttribute('hidden')==='1', style:c.getAttribute('style')!=null?parseInt(c.getAttribute('style'),10):null});
    });
    var rows={}, cells={};
    kids(kid(d,'sheetData'),'row').forEach(function(r){
      var ri=parseInt(r.getAttribute('r'),10)-1;
      rows[ri]={pt:r.getAttribute('ht')?parseFloat(r.getAttribute('ht')):null, hidden:r.getAttribute('hidden')==='1',
        style:r.getAttribute('customFormat')==='1'&&r.getAttribute('s')!=null?parseInt(r.getAttribute('s'),10):null};
      kids(r,'c').forEach(function(c){
        var ref=parseRef(c.getAttribute('r')); if(!ref) return;
        var t=c.getAttribute('t'), v=kid(c,'v'), f=kid(c,'f'), is=kid(c,'is'), val='';
        if(t==='s' && v) val=wb.ss[parseInt(v.textContent,10)]||'';
        else if(t==='inlineStr' && is) val=deepAll(is,'t').map(function(x){ return x.textContent; }).join('');
        else if(t==='b' && v) val=v.textContent==='1'?'TRUE':'FALSE';
        else if(t==='e' && v) val=v.textContent;
        else if(v){ val=v.textContent; if(t!=='str' && val!=='' && !isNaN(+val)) val=+val; }
        cells[ri+','+ref.c]={v:val, f:f?f.textContent:'', s:c.getAttribute('s')!=null?parseInt(c.getAttribute('s'),10):null, num:typeof val==='number'};
      });
    });
    var merges=[];
    deepAll(kid(d,'mergeCells'),'mergeCell').forEach(function(m){ merges.push(parseRange(m.getAttribute('ref'))); });
    var drw=kid(d,'drawing'), drawPath=null;
    if(drw){ var rr=relsOf(wb.files, path)[drw.getAttributeNS(NS_R,'id')||drw.getAttribute('r:id')]; if(rr) drawPath=rr.target; }
    var sh={path:path, cols:cols, defColPx:colPx(defColW,MDW), defRowPt:defRowH, rows:rows, cells:cells, merges:merges, drawPath:drawPath, anchors:null};
    wb.parsed[name]=sh;
    return sh;
  }
  function colInfo(sh, c){ for(var i=0;i<sh.cols.length;i++){ var x=sh.cols[i]; if(c>=x.min&&c<=x.max) return x; } return null; }
  function colWpx(sh, c){ var ci=colInfo(sh,c); if(ci&&ci.hidden) return 0; return ci?ci.px:sh.defColPx; }
  function rowHpx(sh, r){ var ri=sh.rows[r]; if(ri&&ri.hidden) return 0; return ((ri&&ri.pt!=null)?ri.pt:sh.defRowPt)*96/72; }
  function styleOf(sh, r, c){
    var cell=sh.cells[r+','+c];
    if(cell&&cell.s!=null) return cell.s;
    var ri=sh.rows[r]; if(ri&&ri.style!=null) return ri.style;
    var ci=colInfo(sh,c); if(ci&&ci.style!=null) return ci.style;
    return 0;
  }

  // ── drawing (shapes, connectors, pictures) ─────────────────
  function readAnchors(wb, sh){
    if(sh.anchors) return sh.anchors;
    var out=[];
    if(!sh.drawPath||!wb.files[sh.drawPath]){ sh.anchors=out; return out; }
    var rels=relsOf(wb.files, sh.drawPath), d=xml(wb.files[sh.drawPath]).documentElement;
    function pos(e){ return {c:parseInt(kid(e,'col',NS_XDR).textContent,10), co:parseInt(kid(e,'colOff',NS_XDR).textContent,10), r:parseInt(kid(e,'row',NS_XDR).textContent,10), ro:parseInt(kid(e,'rowOff',NS_XDR).textContent,10)}; }
    for(var a=d.firstElementChild;a;a=a.nextElementSibling){
      var kind=a.localName, from=kid(a,'from',NS_XDR), to=kid(a,'to',NS_XDR), ext=kid(a,'ext',NS_XDR), apos=kid(a,'pos',NS_XDR);
      var anc={kind:kind, from:from?pos(from):null, to:to?pos(to):null,
        ext:ext?{cx:+ext.getAttribute('cx'), cy:+ext.getAttribute('cy')}:null,
        pos:apos?{x:+apos.getAttribute('x'), y:+apos.getAttribute('y')}:null, items:[]};
      for(var s=a.firstElementChild;s;s=s.nextElementSibling){ if(['sp','cxnSp','pic','grpSp'].indexOf(s.localName)>=0) anc.items.push(readShape(s, rels)); }
      if(anc.items.length) out.push(anc);
    }
    sh.anchors=out; return out;
  }
  function readXfrm(el){
    var x=deep(el,'xfrm'); if(!x) return null;
    var off=kid(x,'off',NS_A), ext=kid(x,'ext',NS_A), cho=kid(x,'chOff',NS_A), che=kid(x,'chExt',NS_A);
    return {x:off?+off.getAttribute('x'):0, y:off?+off.getAttribute('y'):0, cx:ext?+ext.getAttribute('cx'):0, cy:ext?+ext.getAttribute('cy'):0,
      fh:x.getAttribute('flipH')==='1', fv:x.getAttribute('flipV')==='1', rot:x.getAttribute('rot')?(+x.getAttribute('rot'))/60000:0,
      chx:cho?+cho.getAttribute('x'):null, chy:cho?+cho.getAttribute('y'):null, chcx:che?+che.getAttribute('cx'):null, chcy:che?+che.getAttribute('cy'):null};
  }
  function readShape(s, rels){
    if(s.localName==='grpSp'){
      var g={type:'group', xf:readXfrm(kid(s,'grpSpPr',NS_XDR)), items:[]};
      for(var c=s.firstElementChild;c;c=c.nextElementSibling){ if(['sp','cxnSp','pic','grpSp'].indexOf(c.localName)>=0) g.items.push(readShape(c, rels)); }
      return g;
    }
    var spPr=kid(s,'spPr',NS_XDR), style=kid(s,'style',NS_XDR);
    var o={type:s.localName, xf:readXfrm(spPr), geom:'rect', fill:null, line:null, dash:'solid', lw:9525};
    var pg=spPr&&deep(spPr,'prstGeom'); if(pg) o.geom=pg.getAttribute('prst');
    if(s.localName==='cxnSp' && !pg) o.geom='line';
    // fill
    var nf=spPr&&kid(spPr,'noFill',NS_A), sf=spPr&&kid(spPr,'solidFill',NS_A);
    if(sf) o.fill=drawClr(sf);
    else if(!nf && style && s.localName==='sp'){ var fr=deep(style,'fillRef'); if(fr&&+fr.getAttribute('idx')>0) o.fill='#4472C4'; }
    // line
    var ln=spPr&&kid(spPr,'ln',NS_A);
    if(ln){
      if(ln.getAttribute('w')) o.lw=+ln.getAttribute('w');
      if(kid(ln,'noFill',NS_A)) o.line=null;
      else { var lf=kid(ln,'solidFill',NS_A); o.line=lf?drawClr(lf):'#000000'; }
      var pd=kid(ln,'prstDash',NS_A); if(pd) o.dash=pd.getAttribute('val');
      var he=kid(ln,'headEnd',NS_A), te=kid(ln,'tailEnd',NS_A);
      o.arrow=!!((he&&he.getAttribute('type')&&he.getAttribute('type')!=='none')||(te&&te.getAttribute('type')&&te.getAttribute('type')!=='none'));
    } else if(style){ var lr=deep(style,'lnRef'); o.line=(lr&&+lr.getAttribute('idx')>0)?'#000000':null; }
    if(s.localName==='pic'){
      var bl=deep(s,'blip'); var rid=bl&&(bl.getAttributeNS(NS_R,'embed')||bl.getAttribute('r:embed'));
      o.media=rid&&rels[rid]?rels[rid].target:null; o.line=ln&&!kid(ln,'noFill',NS_A)?o.line:null;
    }
    return o;
  }
  function drawClr(el){
    var c=el.firstElementChild; if(!c) return '#000000';
    if(c.localName==='srgbClr') return '#'+c.getAttribute('val');
    if(c.localName==='sysClr') return '#'+(c.getAttribute('lastClr')||'000000');
    if(c.localName==='schemeClr'){ var v=c.getAttribute('val'); return /^(bg1|lt1)$/.test(v)?'#FFFFFF':/^(tx1|dk1)$/.test(v)?'#000000':'#4472C4'; }
    if(c.localName==='prstClr'){ return c.getAttribute('val')==='white'?'#FFFFFF':'#000000'; }
    return '#000000';
  }
  function loadImage(wb, path){
    if(wb.img[path]) return wb.img[path];
    var u8=wb.files[path]; if(!u8) return Promise.resolve(null);
    var ext=(path.split('.').pop()||'png').toLowerCase();
    var mime=ext==='jpg'||ext==='jpeg'?'image/jpeg':ext==='gif'?'image/gif':ext==='bmp'?'image/bmp':ext==='svg'?'image/svg+xml':ext==='emf'||ext==='wmf'?null:'image/png';
    if(!mime) return Promise.resolve(null);
    wb.img[path]=new Promise(function(res){
      var url=URL.createObjectURL(new Blob([u8],{type:mime})), im=new Image();
      var bin=''; for(var i=0;i<u8.length;i+=0x8000) bin+=String.fromCharCode.apply(null, u8.subarray(i,i+0x8000));
      im.__dataUrl='data:'+mime+';base64,'+btoa(bin);
      im.onload=function(){ res(im); }; im.onerror=function(){ res(null); }; im.src=url;
    });
    return wb.img[path];
  }

  // ── text helpers ────────────────────────────────────────────
  function fmtNum(v){ if(typeof v!=='number') return String(v); if(Number.isInteger(v)) return String(v); var s=String(+v.toPrecision(11)); return s; }
  function fontCss(f, px){ return (f.italic?'italic ':'')+(f.bold?'700 ':'400 ')+px+'px "'+f.name+'"'+FONT_STACK; }
  function wrapLines(ctx, text, maxW){
    var out=[];
    String(text).split(/\r?\n/).forEach(function(par){
      var words=par.split(/(\s+)/), line='';
      words.forEach(function(w){
        var tryL=line+w;
        if(ctx.measureText(tryL).width<=maxW || !line.trim()){
          if(ctx.measureText(tryL).width>maxW && !line.trim()){
            // a single word longer than the cell: break by characters (Excel does too)
            var cur='';
            for(var i=0;i<w.length;i++){ if(ctx.measureText(cur+w[i]).width>maxW && cur){ out.push(cur); cur=''; } cur+=w[i]; }
            line=cur;
          } else line=tryL;
        } else { out.push(line.replace(/\s+$/,'')); line=w.replace(/^\s+/,''); }
      });
      out.push(line.replace(/\s+$/,''));
    });
    return out;
  }
  // QR text from an =IMAGE("…qr?text=…") formula. The URL may be built from
  // pieces: "…text="&B2&"_1OP", ENCODEURL(…), CONCATENATE(…), other sheets.
  function qrFromFormula(f, wb, sh){
    if(!f || !/IMAGE\s*\(/i.test(f)) return null;
    var url=null;
    try{ url=evalImageUrl(f, wb, sh); }catch(e){ url=null; }
    if(url==null) url=f;                      // fall back to the raw formula text
    var m=/[?&](?:text|data|chl|content|value)=([^&"]*)/i.exec(url);
    if(!m || !m[1]) return null;
    try{ return decodeURIComponent(m[1].replace(/\+/g,' ')); }catch(e){ return m[1]; }
  }
  function evalImageUrl(f, wb, sh){
    f=f.replace(/_xlfn\.|_xlws\./g,'');
    var i=f.search(/IMAGE\s*\(/i); if(i<0) return null;
    var src=f.slice(f.indexOf('(',i)+1), pos=0;
    function ws(){ while(pos<src.length && /\s/.test(src[pos])) pos++; }
    function cellText(sheetName, ref){
      var target=sh;
      if(sheetName){ try{ target=parseSheet(wb, sheetName); }catch(e){ return ''; } }
      var rc=parseRef(ref); if(!rc) return '';
      var cell=target.cells[rc.r+','+rc.c]; if(!cell) return '';
      return cell.num?fmtNum(cell.v):String(cell.v==null?'':cell.v);
    }
    function term(){
      ws();
      var ch=src[pos];
      if(ch==='"'){ var out=''; pos++; for(;pos<src.length;pos++){ if(src[pos]==='"'){ if(src[pos+1]==='"'){ out+='"'; pos++; } else { pos++; break; } } else out+=src[pos]; } return out; }
      if(ch==='('){ pos++; var v=expr(); ws(); if(src[pos]===')') pos++; return v; }
      var m=/^(?:'((?:[^']|'')+)'|([A-Za-z0-9_.]+))!(\$?[A-Z]+\$?\d+)/.exec(src.slice(pos));
      if(m){ pos+=m[0].length; return cellText((m[1]||m[2]).replace(/''/g,"'"), m[3]); }
      m=/^([A-Za-z][A-Za-z0-9.]*)\s*\(/.exec(src.slice(pos));
      if(m){
        pos+=m[0].length; var args=[]; ws();
        if(src[pos]!==')'){ for(;;){ args.push(expr()); ws(); if(src[pos]===','||src[pos]===';'){ pos++; continue; } break; } }
        if(src[pos]===')') pos++;
        var fn=m[1].toUpperCase();
        if(fn==='ENCODEURL') return encodeURIComponent(args[0]||'');
        if(fn==='TRIM') return String(args[0]||'').trim().replace(/\s+/g,' ');
        if(fn==='UPPER') return String(args[0]||'').toUpperCase();
        if(fn==='LOWER') return String(args[0]||'').toLowerCase();
        if(fn==='SUBSTITUTE') return String(args[0]||'').split(String(args[1]||'')).join(String(args[2]||''));
        if(fn==='LEFT') return String(args[0]||'').slice(0, args.length>1?+args[1]:1);
        if(fn==='RIGHT'){ var t=String(args[0]||''); return t.slice(t.length-(args.length>1?+args[1]:1)); }
        if(fn==='MID') return String(args[0]||'').substr((+args[1]||1)-1, +args[2]||0);
        return args.join('');               // CONCATENATE, CONCAT, TEXTJOIN-like, TEXT …
      }
      m=/^\$?[A-Z]{1,3}\$?\d+/.exec(src.slice(pos));
      if(m){ pos+=m[0].length; return cellText(null, m[0]); }
      m=/^-?\d+(\.\d+)?/.exec(src.slice(pos));
      if(m){ pos+=m[0].length; return m[0]; }
      throw new Error('formula');
    }
    function expr(){ var v=term(); for(;;){ ws(); if(src[pos]==='&'){ pos++; v=String(v)+String(term()); } else return v; } }
    return String(expr());
  }

  // ── a small Canvas-2D look-alike that records SVG (vector print output) ──
  var _svgSeq=0;
  function SvgCtx(w, h){
    this.pfx='xl'+(++_svgSeq).toString(36)+Math.random().toString(36).slice(2,6)+'_';
    this.w=w; this.h=h; this.out=[]; this.defs=[]; this.nid=0;
    this.st={m:[1,0,0,1,0,0], fillStyle:'#000', strokeStyle:'#000', lineWidth:1, dash:[], font:'10px sans-serif', textBaseline:'alphabetic', clip:null};
    this.stack=[]; this.path=''; this._mc=document.createElement('canvas').getContext('2d');
  }
  (function(P){
    function mul(a,b){ return [a[0]*b[0]+a[2]*b[1], a[1]*b[0]+a[3]*b[1], a[0]*b[2]+a[2]*b[3], a[1]*b[2]+a[3]*b[3], a[0]*b[4]+a[2]*b[5]+a[4], a[1]*b[4]+a[3]*b[5]+a[5]]; }
    function n(v){ return Math.round(v*1000)/1000; }
    function ex(s){ return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'); }
    function def(o,k,get,set){ Object.defineProperty(o,k,{get:get,set:set}); }
    ['fillStyle','strokeStyle','lineWidth','font','textBaseline'].forEach(function(k){ def(P,k,function(){ return this.st[k]; },function(v){ this.st[k]=v; }); });
    def(P,'imageSmoothingEnabled',function(){ return true; },function(){});
    def(P,'imageSmoothingQuality',function(){ return 'high'; },function(){});
    P.save=function(){ this.stack.push(JSON.parse(JSON.stringify(this.st))); };
    P.restore=function(){ if(this.stack.length) this.st=this.stack.pop(); };
    P.translate=function(x,y){ this.st.m=mul(this.st.m,[1,0,0,1,x,y]); };
    P.scale=function(x,y){ this.st.m=mul(this.st.m,[x,0,0,y,0,0]); };
    P.rotate=function(a){ var c=Math.cos(a), s=Math.sin(a); this.st.m=mul(this.st.m,[c,s,-s,c,0,0]); };
    P.setLineDash=function(d){ this.st.dash=(d||[]).slice(); };
    P.measureText=function(t){ this._mc.font=this.st.font; return this._mc.measureText(t); };
    P.beginPath=function(){ this.path=''; };
    P.moveTo=function(x,y){ this.path+='M'+n(x)+' '+n(y); };
    P.lineTo=function(x,y){ this.path+='L'+n(x)+' '+n(y); };
    P.closePath=function(){ this.path+='Z'; };
    P.rect=function(x,y,w,h){ this.path+='M'+n(x)+' '+n(y)+'h'+n(w)+'v'+n(h)+'h'+n(-w)+'Z'; };
    P.roundRect=function(x,y,w,h,r){ r=Math.min(r||0,Math.abs(w)/2,Math.abs(h)/2); this.path+='M'+n(x+r)+' '+n(y)+'H'+n(x+w-r)+'A'+n(r)+' '+n(r)+' 0 0 1 '+n(x+w)+' '+n(y+r)+'V'+n(y+h-r)+'A'+n(r)+' '+n(r)+' 0 0 1 '+n(x+w-r)+' '+n(y+h)+'H'+n(x+r)+'A'+n(r)+' '+n(r)+' 0 0 1 '+n(x)+' '+n(y+h-r)+'V'+n(y+r)+'A'+n(r)+' '+n(r)+' 0 0 1 '+n(x+r)+' '+n(y)+'Z'; };
    P.ellipse=function(cx,cy,rx,ry){ this.path+='M'+n(cx-rx)+' '+n(cy)+'A'+n(rx)+' '+n(ry)+' 0 1 0 '+n(cx+rx)+' '+n(cy)+'A'+n(rx)+' '+n(ry)+' 0 1 0 '+n(cx-rx)+' '+n(cy)+'Z'; };
    P._tf=function(){ var m=this.st.m; return ' transform="matrix('+m.map(n).join(' ')+')"'; };
    P._cl=function(){ return this.st.clip?' clip-path="url(#'+this.st.clip+')"':''; };
    P._emit=function(el){ this.out.push(this.st.clip?'<g'+this._cl()+'>'+el+'</g>':el); };
    P.clip=function(){
      var id=this.pfx+'c'+(++this.nid), inner=this.st.clip?' clip-path="url(#'+this.st.clip+')"':'';
      this.defs.push('<clipPath id="'+id+'" clipPathUnits="userSpaceOnUse"'+inner+'><path d="'+this.path+'"'+this._tf()+'/></clipPath>');
      this.st.clip=id;
    };
    P.fill=function(){ if(this.path) this._emit('<path d="'+this.path+'" fill="'+this.st.fillStyle+'"'+this._tf()+'/>'); };
    P.stroke=function(){
      if(!this.path) return;
      var d=this.st.dash.length?' stroke-dasharray="'+this.st.dash.map(n).join(' ')+'"':'';
      this._emit('<path d="'+this.path+'" fill="none" stroke="'+this.st.strokeStyle+'" stroke-width="'+n(this.st.lineWidth)+'"'+d+this._tf()+'/>');
    };
    P.fillRect=function(x,y,w,h){ this._emit('<rect x="'+n(x)+'" y="'+n(y)+'" width="'+n(w)+'" height="'+n(h)+'" fill="'+this.st.fillStyle+'"'+this._tf()+'/>'); };
    P.fillText=function(t,x,y){
      var f=this.st.font, m=/^(italic )?(\d+) ([\d.]+)px (.*)$/.exec(f)||[], fam=(m[4]||'sans-serif').replace(/"/g,"'");
      var bl=this.st.textBaseline==='middle'?' dominant-baseline="central"':this.st.textBaseline==='top'?' dominant-baseline="text-before-edge"':'';
      this._emit('<text x="'+n(x)+'" y="'+n(y)+'" font-family="'+ex(fam)+'" font-size="'+n(+m[3]||10)+'" font-weight="'+(m[2]||400)+'"'+(m[1]?' font-style="italic"':'')+' fill="'+this.st.fillStyle+'" xml:space="preserve"'+bl+this._tf()+'>'+ex(t)+'</text>');
    };
    P.drawImage=function(im,x,y,w,h){ if(!im||!im.__dataUrl) return; this._emit('<image href="'+im.__dataUrl+'" x="'+n(x)+'" y="'+n(y)+'" width="'+n(w)+'" height="'+n(h)+'" preserveAspectRatio="none"'+this._tf()+'/>'); };
    P.toSVG=function(wMm,hMm){ return '<svg xmlns="http://www.w3.org/2000/svg" width="'+wMm+'mm" height="'+hMm+'mm" viewBox="0 0 '+this.w+' '+this.h+'" text-rendering="geometricPrecision"><defs>'+this.defs.join('')+'</defs>'+this.out.join('')+'</svg>'; };
  })(SvgCtx.prototype);

  // ── main: render one range ──────────────────────────────────
  // opts: {widthMm:99, heightMm:50, dpmm:8, rotate:false}
  async function render(buf, sheetName, range, opts, cacheKey){
    opts=opts||{};
    var wb=await openWorkbook(buf, cacheKey);
    var sh=parseSheet(wb, sheetName||'LABEL');
    var R=parseRange(range), st=wb.styles;
    if(opts.drawingOnly) st={xfs:[],fills:[],borders:[],fonts:[]};   // only the drawing (shapes, pictures)
    // grid in px (96 dpi)
    var xs=[0], ys=[0];
    for(var c=R.c0;c<=R.c1;c++) xs.push(xs[xs.length-1]+colWpx(sh,c));
    for(var r=R.r0;r<=R.r1;r++) ys.push(ys[ys.length-1]+rowHpx(sh,r));
    var W=xs[xs.length-1], H=ys[ys.length-1];
    // page = label, Excel fits the range to one page and centres it
    var pw=opts.widthMm||99, ph=opts.heightMm||50, dpmm=opts.dpmm||8;
    var cw=Math.round(pw*dpmm), chh=Math.round(ph*dpmm);
    var cv=null, ctx;
    if(opts.svg) ctx=new SvgCtx(cw, chh);
    else { cv=document.createElement('canvas'); cv.width=cw; cv.height=chh; ctx=cv.getContext('2d'); }
    ctx.fillStyle='#fff'; ctx.fillRect(0,0,cw,chh);
    var pxPerMm=96/25.4, rangeWmm=W/pxPerMm, rangeHmm=H/pxPerMm;
    var marg=(opts.marginMm!=null?opts.marginMm:0);
    var fit=Math.min((pw-2*marg)/rangeWmm, (ph-2*marg)/rangeHmm);
    if(!opts.grow) fit=Math.min(fit, 4);
    var k=fit*dpmm/pxPerMm;                       // canvas px per sheet px
    var ox=(cw-W*k)/2, oy=(chh-H*k)/2;
    ctx.save(); ctx.translate(ox,oy); ctx.scale(k,k);
    function X(c){ return xs[c-R.c0]; } function Y(r){ return ys[r-R.r0]; }
    // merged areas within range
    var mergeAt={}, covered={};
    sh.merges.forEach(function(m){
      if(m.r1<R.r0||m.r0>R.r1||m.c1<R.c0||m.c0>R.c1) return;
      var mm={r0:Math.max(m.r0,R.r0), c0:Math.max(m.c0,R.c0), r1:Math.min(m.r1,R.r1), c1:Math.min(m.c1,R.c1)};
      mergeAt[m.r0+','+m.c0]=mm;
      for(var rr=m.r0;rr<=m.r1;rr++) for(var cc=m.c0;cc<=m.c1;cc++) if(rr!==m.r0||cc!==m.c0) covered[rr+','+cc]=m;
    });
    function box(r,c){ var m=mergeAt[r+','+c]; if(m) return {x:X(m.c0), y:Y(m.r0), w:X(m.c1+1)-X(m.c0), h:Y(m.r1+1)-Y(m.r0)}; return {x:X(c), y:Y(r), w:X(c+1)-X(c), h:Y(r+1)-Y(r)}; }
    // 1) fills
    for(r=R.r0;r<=R.r1;r++) for(c=R.c0;c<=R.c1;c++){
      if(covered[r+','+c]) continue;
      var xf=st.xfs[styleOf(sh,r,c)]; if(!xf) continue;
      var fl=st.fills[xf.fill]; if(!fl) continue;
      var b=box(r,c); ctx.fillStyle=fl; ctx.fillRect(b.x,b.y,b.w,b.h);
    }
    // 2) borders (each cell draws its own sides; merged cells use the edge cells' borders)
    function edge(x1,y1,x2,y2,bd){
      if(!bd) return;
      var w=1, dash=[];
      switch(bd.style){
        case 'hair': w=0.75; dash=[1,1]; break;
        case 'dotted': dash=[1,1]; break;
        case 'dashed': dash=[3,1]; break;
        case 'dashDot': dash=[4,2,1,2]; break;
        case 'dashDotDot': dash=[4,2,1,2,1,2]; break;
        case 'medium': w=2; break;
        case 'mediumDashed': w=2; dash=[5,2]; break;
        case 'mediumDashDot': w=2; dash=[5,2,1,2]; break;
        case 'mediumDashDotDot': w=2; dash=[5,2,1,2,1,2]; break;
        case 'slantDashDot': w=2; dash=[5,1,2,1]; break;
        case 'thick': w=3; break;
        case 'double': w=1; break;
      }
      ctx.save(); ctx.strokeStyle=bd.color||'#000'; ctx.lineWidth=w; ctx.setLineDash(dash.map(function(v){ return v*Math.max(1,1/k); }));
      var hv=(y1===y2)?0:0.5;
      ctx.beginPath(); ctx.moveTo(x1,y1); ctx.lineTo(x2,y2); ctx.stroke();
      if(bd.style==='double'){ var dx=(y1===y2)?0:2, dy=(y1===y2)?2:0; ctx.beginPath(); ctx.moveTo(x1+dx,y1+dy); ctx.lineTo(x2+dx,y2+dy); ctx.stroke(); }
      ctx.restore();
    }
    for(r=R.r0;r<=R.r1;r++) for(c=R.c0;c<=R.c1;c++){
      var xfb=st.xfs[styleOf(sh,r,c)]; if(!xfb) continue;
      var bo=st.borders[xfb.border]; if(!bo) continue;
      var x0=X(c), x1=X(c+1), y0=Y(r), y1=Y(r+1);
      var m=covered[r+','+c]||mergeAt[r+','+c];
      var isTop=!m||r===m.r0, isBot=!m||r===m.r1, isL=!m||c===m.c0, isR=!m||c===m.c1;
      // a merged area takes its outline from the cells along its edge
      if(isTop) edge(x0,y0,x1,y0,bo.top);
      if(isBot) edge(x0,y1,x1,y1,bo.bottom);
      if(isL) edge(x0,y0,x0,y1,bo.left);
      if(isR) edge(x1,y0,x1,y1,bo.right);
    }
    // Edge cells (LAMINUOJASI, PAGAL FASADA…) get the edge's length next to the
    // text: top/bottom run along the drawing's horizontal side, left/right along
    // the vertical one. Sizes come from the label's "LxWxT" cell.
    var edgeSuffix={};
    if(opts.edgeDims!==false){
      var dc=sh.cells[(R.r0+7)+','+R.c0], dm=dc&&/(\d+(?:[.,]\d+)?)\s*[xX×]\s*(\d+(?:[.,]\d+)?)/.exec(String(dc.v));
      if(dm){
        var L=+dm[1].replace(',','.'), Wd=+dm[2].replace(',','.');
        var hor=L, ver=Wd;
        // a drawn part (shapes) tells which side is horizontal on the label
        var bb=null;
        readAnchors(wb, sh).forEach(function(a){
          if(!a.from||!a.to||a.items.every(function(it){return it.type==='pic';})) return;
          if(a.from.r<R.r0+2||a.to.r>R.r0+6||a.from.c<R.c0+2||a.to.c>R.c0+3) return;
          var p1=anchorPt(a.from), p2=anchorPt(a.to);
          bb=bb?{x0:Math.min(bb.x0,p1.x),y0:Math.min(bb.y0,p1.y),x1:Math.max(bb.x1,p2.x),y1:Math.max(bb.y1,p2.y)}:{x0:p1.x,y0:p1.y,x1:p2.x,y1:p2.y};
        });
        if(bb){ var bw=bb.x1-bb.x0, bh=bb.y1-bb.y0; if(Math.abs(bw-bh)>2){ var big=Math.max(L,Wd), sm=Math.min(L,Wd); hor=bw>bh?big:sm; ver=bw>bh?sm:big; } }
        var nf=function(v){ return String(Math.round(v*10)/10).replace(/\.0$/,''); };
        edgeSuffix[(R.r0+1)+','+(R.c0+2)]=nf(hor); edgeSuffix[(R.r0+6)+','+(R.c0+2)]=nf(hor);
        edgeSuffix[(R.r0+1)+','+(R.c0+1)]=nf(ver); edgeSuffix[(R.r0+1)+','+(R.c0+4)]=nf(ver);
      }
    }
    // 3) text + IMAGE() QR codes
    var qrJobs=[];
    for(r=R.r0;r<=R.r1;r++) for(c=R.c0;c<=R.c1;c++){
      if(covered[r+','+c]) continue;
      var cell=sh.cells[r+','+c]; if(!cell) continue;
      var bx=box(r,c);
      var qrText=qrFromFormula(cell.f, wb, sh);
      if(qrText){ qrJobs.push({b:bx, text:qrText}); continue; }
      if(cell.v===''||cell.v==null) continue;
      if(/^#(REF|VALUE|NAME|N\/A|DIV\/0|BLOCKED|CONNECT|BUSY)/.test(String(cell.v))) continue;
      var xs2=st.xfs[cell.s!=null?cell.s:styleOf(sh,r,c)]||{font:0,h:'general',v:'bottom'};
      var f=st.fonts[xs2.font]||{size:11,name:'Calibri',color:'#000'};
      if(edgeSuffix[r+','+c] && !cell.num && /[A-Za-zĄČĘĖĮŠŲŪŽąčęėįšųūž]/.test(String(cell.v)))
        cell={v:String(cell.v)+' · '+edgeSuffix[r+','+c], f:cell.f, s:cell.s, num:false};
      drawText(ctx, cell, xs2, f, bx, r, c);
    }
    // Badges in empty cells (e.g. the part's number on the nested sheet)
    (opts.badges||[]).forEach(function(bg){
      if(!bg||!bg.text) return;
      var rr=R.r0+bg.row, cc=R.c0+bg.col; if(rr>R.r1||cc>R.c1) return;
      var ec=sh.cells[rr+','+cc]; if(ec && ec.v!=='' && ec.v!=null) return;
      if(covered[rr+','+cc]) return;
      var bq=box(rr,cc), ins=Math.max(1, bq.h*0.08);
      ctx.save();
      if(bg.invert){ ctx.fillStyle='#000'; ctx.fillRect(bq.x+ins, bq.y+ins, bq.w-2*ins, bq.h-2*ins); }
      var fpx=(bq.h-2*ins)*0.86;
      ctx.font='700 '+fpx+'px Calibri, Carlito, "Segoe UI", Arial, sans-serif';
      var tw=ctx.measureText(bg.text).width, maxW=bq.w-4*ins;
      if(tw>maxW){ fpx*=maxW/tw; ctx.font='700 '+fpx+'px Calibri, Carlito, "Segoe UI", Arial, sans-serif'; tw=ctx.measureText(bg.text).width; }
      ctx.fillStyle=bg.invert?'#fff':'#000'; ctx.textBaseline='alphabetic';
      ctx.fillText(bg.text, bq.x+(bq.w-tw)/2, bq.y+bq.h/2+fpx*0.36);
      ctx.restore();
    });
    function drawText(ctx, cell, x, f, b, r, c){
      var text=cell.num?fmtNum(cell.v):String(cell.v);
      var px=f.size*96/72, pad=2+x.indent*7;
      var rot=x.rot||0, vertical=(rot===90||rot===180), stacked=(rot===255);
      var availW=(vertical?b.h:b.w)-2*pad, availH=(vertical?b.w:b.h)-1;
      ctx.save();
      ctx.beginPath(); ctx.rect(b.x,b.y,b.w,b.h);
      // text that overflows (no wrap / shrink / merge) may run into empty neighbours
      var h=x.h; if(h==='general') h=cell.num?'right':'left';
      if(!x.wrap && !x.shrink && !vertical && !mergeAt[r+','+c]){
        var maxRight=b.x+b.w, maxLeft=b.x;
        if(h==='left'||h==='center'){ for(var cc=c+1;cc<=R.c1;cc++){ var nc=sh.cells[r+','+cc]; if((nc&&nc.v!==''&&nc.v!=null)||covered[r+','+cc]||mergeAt[r+','+cc]) break; maxRight=X(cc+1); } }
        if(h==='right'||h==='center'){ for(var cl=c-1;cl>=R.c0;cl--){ var pc=sh.cells[r+','+cl]; if((pc&&pc.v!==''&&pc.v!=null)||covered[r+','+cl]||mergeAt[r+','+cl]) break; maxLeft=X(cl); } }
        ctx.beginPath(); ctx.rect(maxLeft,b.y,maxRight-maxLeft,b.h);
      }
      ctx.clip();
      ctx.font=fontCss(f,px);
      var lines=[text];
      if(x.wrap) lines=wrapLines(ctx, text, availW);
      if(x.shrink && !x.wrap){
        var tw=ctx.measureText(text).width;
        if(tw>availW && availW>0){ px=px*availW/tw; ctx.font=fontCss(f,px); }
      }
      var lh=px*1.22;
      if(x.shrink && x.wrap){
        // Excel ignores shrink when wrap is on; keep lines inside the cell height
      }
      ctx.fillStyle=f.color||'#000'; ctx.textBaseline='alphabetic';
      var cx=b.x+b.w/2, cy=b.y+b.h/2;
      ctx.translate(cx,cy);
      if(rot===90) ctx.rotate(-Math.PI/2);
      else if(rot===180) ctx.rotate(Math.PI/2);
      else if(rot>0&&rot<90) ctx.rotate(-rot*Math.PI/180);
      else if(rot>90&&rot<180) ctx.rotate((rot-90)*Math.PI/180);
      var bw=vertical?b.h:b.w, bh=vertical?b.w:b.h;
      var asc=px*0.75, desc=px*0.25, total=lines.length*lh - (lh-px*1.0);
      var top;
      if(x.v==='top') top=-bh/2+1; else if(x.v==='center'||x.v==='justify'||x.v==='distributed') top=-total/2; else top=bh/2-total-1;
      lines.forEach(function(ln,i){
        var w=ctx.measureText(ln).width, lx;
        if(h==='center'||h==='centerContinuous') lx=-w/2; else if(h==='right') lx=bw/2-pad-w; else lx=-bw/2+pad;
        var ly=top+i*lh+asc+ (px*0.05);
        ctx.fillText(ln, lx, ly);
        if(f.underline){
          var uy=ly+px*0.12; ctx.fillRect(lx, uy, w, Math.max(0.6, px/16));
          if(f.underline==='double'||f.underline==='doubleAccounting') ctx.fillRect(lx, uy+px*0.12, w, Math.max(0.6, px/16));
        }
        if(f.strike) ctx.fillRect(lx, ly-px*0.3, w, Math.max(0.6,px/16));
      });
      ctx.restore();
    }
    // QR from =IMAGE(): Excel fits the picture inside the cell keeping its shape
    var qrDone=[];
    function drawQR(j){
      qrDone.push(j.b);
      var mtx=(window.QR&&window.QR.encode)?window.QR.encode(j.text):null; if(!mtx) return;
      var n=mtx.length, quiet=2;                       // quickchart.io adds a small white margin
      var side=Math.min(j.b.w, j.b.h), mod=side/(n+2*quiet);
      // snap modules to whole printer dots so the code prints crisp
      var dotsPerMod=Math.max(1, Math.floor(mod*k)); mod=dotsPerMod/k;
      var size=mod*n, x0=j.b.x+(j.b.w-size)/2, y0=j.b.y+(j.b.h-size)/2;
      var ax=Math.round((ox+x0*k))/k - ox/k, ay=Math.round((oy+y0*k))/k - oy/k;
      ctx.fillStyle='#000';
      for(var rr=0;rr<n;rr++) for(var cc=0;cc<n;cc++) if(mtx[rr][cc]) ctx.fillRect(ax+cc*mod, ay+rr*mod, mod+0.01/k, mod+0.01/k);
    }
    qrJobs.forEach(drawQR);
    // 4) drawing layer
    var anchors=readAnchors(wb, sh);
    function anchorPt(p){ // {c,co,r,ro} → sheet px relative to range
      var x=0, y=0, cc, rr;
      if(p.c>=R.c0){ for(cc=R.c0;cc<p.c;cc++) x+=colWpx(sh,cc); } else { for(cc=p.c;cc<R.c0;cc++) x-=colWpx(sh,cc); }
      if(p.r>=R.r0){ for(rr=R.r0;rr<p.r;rr++) y+=rowHpx(sh,rr); } else { for(rr=p.r;rr<R.r0;rr++) y-=rowHpx(sh,rr); }
      return {x:x+p.co/EMU_PX, y:y+p.ro/EMU_PX};
    }
    var picJobs=[];
    anchors.forEach(function(a){
      var tl, br;
      if(a.kind==='twoCellAnchor' && a.from && a.to){
        // skip anchors entirely outside the range rows/cols
        if(a.to.r<R.r0 || a.from.r>R.r1 || a.to.c<R.c0 || a.from.c>R.c1) return;
        tl=anchorPt(a.from); br=anchorPt(a.to);
      } else if(a.kind==='oneCellAnchor' && a.from && a.ext){
        if(a.from.r<R.r0 || a.from.r>R.r1 || a.from.c<R.c0 || a.from.c>R.c1) return;
        tl=anchorPt(a.from); br={x:tl.x+a.ext.cx/EMU_PX, y:tl.y+a.ext.cy/EMU_PX};
      } else return;
      a.items.forEach(function(it){ drawItem(it, {x:tl.x, y:tl.y, w:br.x-tl.x, h:br.y-tl.y}, null); });
    });
    function drawItem(it, bx, grp){
      // grp maps child EMU coordinates to the group's box
      var b=bx;
      if(grp && it.xf){
        b={x:grp.x+(it.xf.x-grp.chx)*grp.sx, y:grp.y+(it.xf.y-grp.chy)*grp.sy, w:it.xf.cx*grp.sx, h:it.xf.cy*grp.sy};
      }
      if(it.type==='group'){
        var xf=it.xf||{}; var chcx=xf.chcx||xf.cx||1, chcy=xf.chcy||xf.cy||1;
        var g={x:b.x, y:b.y, chx:xf.chx!=null?xf.chx:xf.x, chy:xf.chy!=null?xf.chy:xf.y, sx:b.w/chcx, sy:b.h/chcy};
        it.items.forEach(function(ch){ drawItem(ch, b, g); });
        return;
      }
      if(it.type==='pic'){ if(it.media) picJobs.push({it:it, b:b}); return; }
      ctx.save();
      if(it.xf && it.xf.rot){ ctx.translate(b.x+b.w/2,b.y+b.h/2); ctx.rotate(it.xf.rot*Math.PI/180); ctx.translate(-(b.x+b.w/2),-(b.y+b.h/2)); }
      var lw=Math.max(it.lw/EMU_PX, 0.75/k*1.0);
      ctx.lineWidth=it.lw/EMU_PX < 1/k ? 1/k : it.lw/EMU_PX;   // never thinner than one printer dot
      var dashes={dash:[4,3], sysDash:[3,1], sysDot:[1,1], dot:[1,2], lgDash:[8,3], dashDot:[4,3,1,3], sysDashDot:[3,1,1,1]};
      var dw=Math.max(ctx.lineWidth, 1/k);
      ctx.setLineDash((dashes[it.dash]||[]).map(function(v){ return v*dw; }));
      ctx.strokeStyle=it.line||'#000';
      if(it.geom==='line' || it.geom==='straightConnector1' || /Connector/.test(it.geom)){
        var x1=b.x, y1=b.y, x2=b.x+b.w, y2=b.y+b.h;
        if(it.xf&&it.xf.fh){ var t=x1; x1=x2; x2=t; }
        if(it.xf&&it.xf.fv){ var u=y1; y1=y2; y2=u; }
        if(it.line){ ctx.beginPath(); ctx.moveTo(x1,y1); ctx.lineTo(x2,y2); ctx.stroke(); }
      } else {
        ctx.beginPath();
        if(it.geom==='ellipse'){ ctx.ellipse(b.x+b.w/2, b.y+b.h/2, Math.abs(b.w/2), Math.abs(b.h/2), 0, 0, Math.PI*2); }
        else if(it.geom==='roundRect'){ var rr=Math.min(Math.abs(b.w),Math.abs(b.h))*0.1667; if(ctx.roundRect) ctx.roundRect(b.x,b.y,b.w,b.h,rr); else ctx.rect(b.x,b.y,b.w,b.h); }
        else if(it.geom==='triangle'){ ctx.moveTo(b.x+b.w/2,b.y); ctx.lineTo(b.x+b.w,b.y+b.h); ctx.lineTo(b.x,b.y+b.h); ctx.closePath(); }
        else ctx.rect(b.x,b.y,b.w,b.h);
        if(it.fill){ ctx.fillStyle=it.fill; ctx.fill(); }
        if(it.line) ctx.stroke();
      }
      ctx.restore();
    }
    for(var pi=0;pi<picJobs.length;pi++){
      var pj=picJobs[pi], im=await loadImage(wb, pj.it.media);
      if(im){
        ctx.save(); ctx.imageSmoothingEnabled=true; ctx.imageSmoothingQuality='high';
        ctx.drawImage(im, pj.b.x, pj.b.y, pj.b.w, pj.b.h); ctx.restore();
        qrDone.push(pj.b);
      }
    }
    // QR codes the sheet could not give us (pictures linked to files on the
    // SolidWorks PC, web images, macros): draw the CNC op codes Nesting read
    // from the reportlist into the 1OP / 2OP boxes, if those boxes are empty.
    (opts.qr||[]).forEach(function(q){
      if(!q || !q.text) return;
      var rr=R.r0+(q.row||1), cc=R.c0+(q.col||0);
      if(rr>R.r1 || cc>R.c1) return;
      var bq=box(rr,cc);
      var taken=qrDone.some(function(d){ return d.x < bq.x+bq.w-1 && d.x+d.w > bq.x+1 && d.y < bq.y+bq.h-1 && d.y+d.h > bq.y+1; });
      if(!taken){ ctx.save(); ctx.beginPath(); ctx.rect(bq.x,bq.y,bq.w,bq.h); ctx.fillStyle='#fff'; ctx.fill(); ctx.restore(); drawQR({b:bq, text:q.text}); }
    });
    ctx.restore();
    return opts.svg ? ctx.toSVG(pw, ph) : cv;
  }

  // ── output helpers ──────────────────────────────────────────
  // 1-bit ZPL ^GFA from a canvas; rotate=true turns a landscape label 90°
  // (the GK420d feeds 99 × 50 labels with the 50 mm side across the head).
  function canvasToZPL(cv, rotate, threshold, outW, outH){
    threshold=threshold||150;
    if(outW && outH && (cv.width!==outW || cv.height!==outH)){
      // area-average a high-resolution drawing down to the printer's dots:
      // much cleaner letters than drawing at 203 dpi directly
      var cur=cv;
      while(cur.width/2>=outW*1.0001 && cur.height/2>=outH*1.0001 && cur.width%2===0 && cur.height%2===0){
        var h2=document.createElement('canvas'); h2.width=cur.width/2; h2.height=cur.height/2;
        var g2=h2.getContext('2d'); g2.imageSmoothingEnabled=true; g2.imageSmoothingQuality='high'; g2.drawImage(cur,0,0,h2.width,h2.height); cur=h2;
      }
      var dn=document.createElement('canvas'); dn.width=outW; dn.height=outH;
      var gd=dn.getContext('2d'); gd.imageSmoothingEnabled=true; gd.imageSmoothingQuality='high'; gd.fillStyle='#fff'; gd.fillRect(0,0,outW,outH); gd.drawImage(cur,0,0,outW,outH);
      cv=dn;
    }
    var src=cv, W=cv.width, H=cv.height;
    if(rotate){
      var t=document.createElement('canvas'); t.width=H; t.height=W;
      var g=t.getContext('2d'); g.fillStyle='#fff'; g.fillRect(0,0,H,W);
      g.translate(0,W); g.rotate(-Math.PI/2); g.drawImage(cv,0,0);
      src=t; W=t.width; H=t.height;
    }
    var px=src.getContext('2d').getImageData(0,0,W,H).data, bpr=Math.ceil(W/8), hex=[], HEX='0123456789ABCDEF';
    for(var y=0;y<H;y++){
      var row='';
      for(var bx=0;bx<bpr;bx++){
        var byte=0;
        for(var bit=0;bit<8;bit++){
          var x=bx*8+bit; if(x>=W) break;
          var i=(y*W+x)*4, lum=px[i]*0.3+px[i+1]*0.59+px[i+2]*0.11;
          if(px[i+3]>=128 && lum<threshold) byte|=(0x80>>bit);
        }
        row+=HEX[byte>>4]+HEX[byte&15];
      }
      hex.push(row);
    }
    var total=bpr*H;
    return '^XA^PR2^PW'+W+'^LL'+H+'^LH0,0^FO0,0^GFA,'+total+','+total+','+bpr+','+hex.join('')+'^FS^XZ';
  }

  // Open the system print dialog with one label per page (no extra software).
  // One label per page. Every page is a fixed box a hair smaller than the label
  // so rounding can never push content onto an extra (blank) page.
  function printHTML(items, widthMm, heightMm){
    var pages=(items||[]).filter(function(x){ return x!=null && x!==''; }).map(function(it){
      var inner = (typeof it==='string') ? it : '<img alt="" src="'+it.toDataURL('image/png')+'">';
      return '<div class="pg">'+inner+'</div>';
    });
    var hh=(heightMm-0.2).toFixed(2), ww=(widthMm-0.2).toFixed(2);
    return '<!doctype html><html><head><meta charset="utf-8"><style>'
      +'@page{size:'+widthMm+'mm '+heightMm+'mm;margin:0}'
      +'html,body{margin:0;padding:0;background:#fff}'
      +'.pg{position:relative;display:block;width:'+ww+'mm;height:'+hh+'mm;overflow:hidden;break-inside:avoid;page-break-inside:avoid;break-after:page;page-break-after:always}'
      +'.pg:last-child{break-after:auto;page-break-after:auto}'
      +'.pg svg,.pg img{position:absolute;left:0;top:0;display:block;width:100%;height:100%}'
      +'.pg img{image-rendering:pixelated;image-rendering:crisp-edges}'
      +'*{-webkit-print-color-adjust:exact;print-color-adjust:exact}'
      +'</style></head><body>'+pages.join('')+'</body></html>';
  }
  function printDialog(items, widthMm, heightMm){
    return new Promise(function(resolve){
      items=(items||[]).filter(function(x){ return x!=null && x!==''; });
      if(!items.length){ resolve(false); return; }
      var fr=document.createElement('iframe');
      fr.style.cssText='position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0';
      document.body.appendChild(fr);
      var doc=fr.contentDocument;
      doc.open(); doc.write(printHTML(items, widthMm, heightMm)); doc.close();
      var imgs=Array.prototype.slice.call(doc.images);
      var waits=imgs.map(function(im){ return im.complete?Promise.resolve():new Promise(function(r){ im.onload=r; im.onerror=r; }); });
      if(doc.fonts && doc.fonts.ready) waits.push(doc.fonts.ready.catch(function(){}));
      Promise.all(waits).then(function(){
        setTimeout(function(){
          var fin=false, done=function(){ if(fin) return; fin=true; setTimeout(function(){ try{ fr.remove(); }catch(e){} }, 1000); resolve(true); };
          try{ fr.contentWindow.onafterprint=done; fr.contentWindow.focus(); fr.contentWindow.print(); }catch(e){ done(); }
          setTimeout(done, 120000);
        }, 80);
      });
    });
  }

  // QR texts of the 1OP / 2OP cells of a label range (formulas evaluated)
  async function qrTexts(buf, sheetName, range, cacheKey){
    var wb=await openWorkbook(buf, cacheKey), sh=parseSheet(wb, sheetName||'LABEL'), R=parseRange(range);
    return [0,5].map(function(dc){ var c=sh.cells[(R.r0+1)+','+(R.c0+dc)]; return c?(qrFromFormula(c.f, wb, sh)||''):''; });
  }
  // What a reportlist label says, as data (for other label layouts):
  // names, size, material, the four edge texts and which part side lies
  // horizontally in its drawing, and the QR texts.
  async function labelInfo(buf, sheetName, range, cacheKey){
    var wb=await openWorkbook(buf, cacheKey), sh=parseSheet(wb, sheetName||'LABEL'), R=parseRange(range);
    var v=function(dr,dc){ var c=sh.cells[(R.r0+dr)+','+(R.c0+dc)]; if(!c) return ''; return c.num?fmtNum(c.v):String(c.v==null?'':c.v); };
    var out={full:v(0,1), short:v(7,3), dims:v(7,0), mat:v(8,0), edges:{top:v(1,2), bottom:v(6,2), left:v(1,1), right:v(1,4)}, hor:null, ver:null, qr:['','']};
    var q=await qrTexts(buf, sheetName, range, cacheKey); out.qr=q;
    var dm=/(\d+(?:[.,]\d+)?)\s*[xX×]\s*(\d+(?:[.,]\d+)?)(?:\s*[xX×]\s*(\d+(?:[.,]\d+)?))?/.exec(out.dims);
    if(dm){
      var L=+dm[1].replace(',','.'), W=+dm[2].replace(',','.'); out.L=L; out.W=W; out.T=dm[3]?+dm[3].replace(',','.'):null;
      out.hor=L; out.ver=W;
      var colX=function(c){ var x=0; for(var i=0;i<c;i++) x+=colWpx(sh,i); return x; }, rowY=function(r){ var y=0; for(var i=0;i<r;i++) y+=rowHpx(sh,i); return y; };
      var pt=function(p){ return {x:colX(p.c)+p.co/EMU_PX, y:rowY(p.r)+p.ro/EMU_PX}; };
      var bb=null;
      readAnchors(wb, sh).forEach(function(a){
        if(!a.from||!a.to||a.items.every(function(it){return it.type==='pic';})) return;
        if(a.from.r<R.r0+2||a.to.r>R.r0+6||a.from.c<R.c0+2||a.to.c>R.c0+3) return;
        var p1=pt(a.from), p2=pt(a.to);
        bb=bb?{x0:Math.min(bb.x0,p1.x),y0:Math.min(bb.y0,p1.y),x1:Math.max(bb.x1,p2.x),y1:Math.max(bb.y1,p2.y)}:{x0:p1.x,y0:p1.y,x1:p2.x,y1:p2.y};
      });
      if(bb){ var bw=bb.x1-bb.x0, bh=bb.y1-bb.y0; if(Math.abs(bw-bh)>2){ var big=Math.max(L,W), sm=Math.min(L,W); out.hor=bw>bh?big:sm; out.ver=bw>bh?sm:big; } }
      out.hasDrawing=!!bb;
    }
    return out;
  }
  // The shapes of a label's part drawing (image area of the label range) as
  // plain data in EMU — for drawing the part again, larger and clearer.
  async function drawingPrims(buf, sheetName, range, cacheKey){
    var wb=await openWorkbook(buf, cacheKey), sh=parseSheet(wb, sheetName||'LABEL'), R=parseRange(range), out=[];
    readAnchors(wb, sh).forEach(function(a){
      var f=a.from; if(!f) return;
      if(f.r<R.r0+2||f.r>R.r0+6||f.c<R.c0+2||f.c>R.c0+3) return;
      (function walk(items){ items.forEach(function(it){
        if(it.type==='group'){ walk(it.items||[]); return; }
        if(!it.xf) return;
        out.push({type:it.type, geom:it.geom, x:it.xf.x, y:it.xf.y, w:it.xf.cx, h:it.xf.cy, fh:it.xf.fh, fv:it.xf.fv, fill:it.fill, line:it.line, dash:it.dash, lw:it.lw, arrow:!!it.arrow});
      }); })(a.items);
    });
    return out;
  }
  window.XlLabel={render:render, qrTexts:qrTexts, labelInfo:labelInfo, drawingPrims:drawingPrims, canvasToZPL:canvasToZPL, printDialog:printDialog, printHTML:printHTML, open:openWorkbook, _parseRange:parseRange};
})();
