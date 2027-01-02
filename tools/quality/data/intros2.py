import json,re,collections,sys
P='/tmp/claude-0/s/711542353282/scratchpad/lostink/'; d=json.load(open(P+'intros.json'))
PLAIN=re.compile(r"""section\s+[a-e#]\b:?|answer\s+(?:all|one|two|three|any|either|both|question|this|the)\b[^.]*\.?|write\s+your\s+answers?[^.]*\.|some questions must be answered[^.]*\.|if you change your mind[^.]*\.|
 |you\s+(?:should|must|are advised|may|will|can)\b[^.]*\.|for questions? [^.]*\.|mark your answer[^.]*\.|then mark[^.]*\.|put a cross[^.]*\.|select one answer[^.]*\.|each question[^.]*\.|one or more[^.]*\.|there are [^.]*marks[^.]*\.|
 |the total (?:mark|number)[^.]*\.|calculators? [^.]*\.|show (?:all|your)[^.]*\.|all working[^.]*\.|without sufficient[^.]*\.|unless otherwise[^.]*\.|in this section[^.]*\.?|leave blank|do not write[^.]*|not write in this area|blank page|\beither\b|\bor\b|
 |indicate which question[^.]*\.|your working[^.]*\.|diagrams? are not[^.]*\.|total for section [a-e#] = \S+ marks|use this space[^.]*\.[^.]*\.|anything you write[^.]*\.|begin your answer[^.]*\.""".replace('\n',''),re.I)
def rest(t): return ' '.join(PLAIN.sub(' ',' '.join(t.split())).split())
if __name__=='__main__':
    n=0; c=collections.Counter()
    for x in d:
        r=rest(x[4]); w=re.findall(r'[A-Za-z]{3,}',r)
        if x[5]!=sys.argv[1] or len(w)<5 or re.search(r'chi-squared|[\uff00-\uffef]{5}|psychology and|one or more of the three|responses A to D|qualitative analysis',r,re.I): continue
        n+=1; c[(x[9][0] if x[9] else '',x[6][-30:-4])]+=1
        if n<=int(sys.argv[2]): print(x[6][-28:],'q'+str(x[7]),'p',x[1],'y',x[2],x[3],'|',r[:210])
    print(n); print(c.most_common(50))
