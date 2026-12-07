#!/usr/bin/env python3
"""The cabinet builder's part drawings (DBPartDrw, builder/index.html) as a file the offer's drawing library can load:
   partdrw.js runs the module inside the library's own window (DBStepLib), where drawings.js looks for it.
   Usage: python3 tools/make-partdrw.py offer-test [brezinys ...]"""
import re, sys, os, datetime
here = os.path.dirname(os.path.abspath(__file__)); root = os.path.dirname(here)
src = open(os.path.join(root, 'builder', 'index.html'), encoding='utf-8').read()
end = src.index('root.DBPartDrw = { add:add')
start = src.rindex('(function (root) {', 0, end)
stop = src.index('})(typeof window !== \'undefined\' ? window : this);', end) + len('})(typeof window !== \'undefined\' ? window : this);')
mod = src[start:stop]
out = ("/* =====================================================================\n"
       "   Dėdės Baldai · the cabinet builder's part drawings (DBPartDrw) for the offer's drawing library (step-drawlib.js)\n"
       "   Taken from builder/index.html by tools/make-partdrw.py on %s — do not edit by hand.\n"
       "   ===================================================================== */\n"
       "(function (page) {\n'use strict';\nif (!page.DBStepLib || page.DBStepLib.DBPartDrw) return;\n(function (window) {\n%s\n}).call(page.DBStepLib, page.DBStepLib);\n})(window);\n") % (datetime.date.today().isoformat(), mod)
for d in sys.argv[1:] or ['offer-test']:
    open(os.path.join(root, d, 'partdrw.js'), 'w', encoding='utf-8').write(out)
    print(d + '/partdrw.js', len(out))
