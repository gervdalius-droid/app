"""jsx.py — pull top-level functions, vars and IIFEs out of a big JS block by name: brace matching that skips strings,
   template literals, comments and regular expressions. Used by build_feed.py."""
import re
def _end(src, i):
    # i at the first '{' (function body) or at start of a var statement; returns index after the matching close
    depth=0; k=i; n=len(src); prev=''
    while k<n:
        ch=src[k]
        if ch in '"\'`':
            q=ch; k+=1
            while k<n and src[k]!=q:
                if src[k]=='\\': k+=1
                elif q=='`' and src[k]=='$' and k+1<n and src[k+1]=='{':
                    # template expression: skip balanced
                    d=1; k+=2
                    while k<n and d:
                        if src[k]=='{': d+=1
                        elif src[k]=='}': d-=1
                        k+=1
                    continue
                k+=1
            k+=1; prev='a'; continue
        if ch=='/' and k+1<n and src[k+1]=='/':
            k=src.find('\n',k); k = n if k<0 else k; continue
        if ch=='/' and k+1<n and src[k+1]=='*':
            k=src.find('*/',k+2)+2; continue
        if ch=='/':
            # regex if previous significant char is an operator / open bracket
            j=k-1
            while j>=0 and src[j] in ' \t\n': j-=1
            if j<0 or src[j] in '(,=:[!&|?{};+-*%<>~^' or src[j-5:j+1].endswith('return'):
                k+=1; cls=False
                while k<n:
                    c2=src[k]
                    if c2=='\\': k+=2; continue
                    if c2=='[': cls=True
                    elif c2==']': cls=False
                    elif c2=='/' and not cls: break
                    k+=1
                k+=1
                while k<n and src[k].isalpha(): k+=1
                continue
        if ch=='{': depth+=1
        elif ch=='}':
            depth-=1
            if depth==0: return k+1
        k+=1
    raise ValueError('unbalanced')
def func(src, name):
    m=re.search(r'(?m)^function '+re.escape(name)+r'\s*\(', src)
    if not m: raise KeyError(name)
    b=src.index('{', m.end())
    # parameters may contain defaults with braces? assume not
    return src[m.start():_end(src,b)]
def var(src, name):
    m=re.search(r'(?m)^var '+re.escape(name)+r'\s*=', src)
    if not m: raise KeyError(name)
    k=m.end()
    while src[k] in ' \t': k+=1
    if src[k] in '{[':
        # find matching bracket of either kind
        op=src[k]; cl='}' if op=='{' else ']'
        depth=0; j=k
        e=_end_br(src,k,op,cl)
        semi=src.find(';',e)
        return src[m.start():semi+1]
    semi=src.find(';\n',k); return src[m.start():semi+1]
def _end_br(src,k,op,cl):
    depth=0; n=len(src); j=k
    while j<n:
        ch=src[j]
        if ch in '"\'':
            q=ch; j+=1
            while j<n and src[j]!=q:
                if src[j]=='\\': j+=1
                j+=1
            j+=1; continue
        if ch=='/' and src[j+1]=='/':
            j=src.find('\n',j); continue
        if ch==op: depth+=1
        elif ch==cl:
            depth-=1
            if depth==0: return j+1
        j+=1
    raise ValueError('unbalanced '+op)

def block_after(src, head):
    """an IIFE that starts with head, e.g. '(function normSettings()': up to its closing ')();'"""
    i = src.index(head); b = src.index('{', i); e = _end(src, b)
    tail = src[e:e + 4]
    assert tail.startswith(')();') or tail.startswith(')()'), 'not an IIFE: ' + tail
    k = src.index(';', e) + 1
    return src[i:k]
