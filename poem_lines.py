"""Preserve poem punctuation/paragraphs; mirror Android PoemLines semantics."""
import re
PAUSES='，、；：。！？,.!?;:'
TERMINAL='。！？.!?'
CLOSING='”’」』）】》〉〕)]}'
OPENING='“‘「『（【《〈〔([{'

def segments(value, marks):
    result=[]; start=0; i=0
    while i<len(value):
        char=value[i];i+=1
        if char not in marks:continue
        while i<len(value) and value[i] in PAUSES+CLOSING:i+=1
        part=value[start:i].strip()
        if part:result.append(part)
        start=i
    if value[start:].strip():result.append(value[start:].strip())
    return result

def paragraphs(title, lines):
    rows=[]
    for value in lines[:80]:
        for row in str(value).split('\n'):
            if not row.strip():
                if rows and rows[-1]:rows.append('')
            else:rows.extend(segments(row.strip(),TERMINAL))
    if rows and not rows[-1]:rows.pop()
    group=re.search(r'([二两三四五六七八九2-9])首$',title.strip())
    if '' in rows or not group:return rows
    numeral=group[1];count=int(numeral) if numeral.isdigit() else 2 if numeral=='两' else '一二三四五六七八九'.index(numeral)+1
    verses=[v for row in rows for v in segments(row,PAUSES)]
    lengths={len(v.rstrip(PAUSES)) for v in verses}
    if len(verses)!=count*4 or len(lengths)!=1 or next(iter(lengths)) not in (5,7):return rows
    groups=[verses[i:i+4] for i in range(0,len(verses),4)]
    if any(g[-1][-1] not in TERMINAL for g in groups):return rows
    return [row for i,g in enumerate(groups) for row in ([''] if i else [])+g]

def wrap(row,width,measure):
    if not row or measure(row)<=width:return [row]
    result=[]
    for phrase in segments(row,PAUSES):
        remaining=phrase
        while remaining and measure(remaining)>width:
            end=0
            while end<len(remaining) and measure(remaining[:end+1])<=width:end+=1
            end=max(1,end)
            while end<len(remaining) and end>1 and (remaining[end] in PAUSES+CLOSING or remaining[end-1] in OPENING):end-=1
            result.append(remaining[:end]);remaining=remaining[end:].lstrip()
        if remaining:result.append(remaining)
    return result
