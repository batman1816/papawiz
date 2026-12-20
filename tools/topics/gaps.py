"""List numbering gaps (missing sibling codes) in built trees. Usage: python3 gaps.py [tree.json ...]"""
import glob, json, re, sys
for f in sys.argv[1:] or sorted(glob.glob("trees/*.json")):
    t = json.load(open(f))
    kids = {}
    for n in t["nodes"]:
        kids.setdefault(n["parent_key"], []).append(n["code"])
    miss = []
    for p, cs in kids.items():
        nums = []
        for c in cs:
            m = re.search(r'(\d+)\)?$', c)
            if m: nums.append(int(m.group(1)))
        if nums:
            exp = set(range(1, max(nums) + 1)) - set(nums)
            if exp: miss.append(f"{p}:{sorted(exp)}")
    if miss: print(f.split('/')[-1], " ".join(miss))
    # chapters with no children although most chapters have some
    chaps = [n for n in t["nodes"] if n["level"] == "chapter"]
    bare = [n["code"] for n in chaps if n["key"] not in kids]
    if bare and len(bare) < len(chaps) / 2:
        print(f.split('/')[-1], "childless chapters:", bare)
