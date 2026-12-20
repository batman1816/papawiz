"""Print candidate numbered headings (chapter / topic / subtopic lines) from a syllabus text
layer, to help curate the topic tree by hand. Usage: python3 -I outline.py SOURCE.txt [START_REGEX]"""
import re
import sys

HEAD = re.compile(r'^\s{0,40}([A-Z]{0,2}\d{1,2}(?:\.\d{1,2}){0,2})\s+([A-Z(][^\t]{2,140}?)\s*$')
VERBS = re.compile(r'^(Describe|State|Know|Recall|Define|Explain|Understand|Use|Calculate|Determine|Identify|Draw|Show|'
                   r'Interpret|Investigate|Sketch|Suggest|Recognise|Name|List|Outline|Compare|Analyse|Evaluate|Discuss|'
                   r'Apply|Distinguish|Plot|Construct|Deduce|Predict|Write|Convert|Solve|Find|Carry|Be|Demonstrate|'
                   r'Relate|Select|Read|Perform|Measure|Record|Classify|Choose|Give|Assess|Work|Infer|Estimate|Prepare|'
                   r'Complete|Make|Handle|Simplify|Expand|Factorise|Manipulate|Represent)\b')


def main(path, start=None):
    lines = open(path, encoding="utf-8", errors="replace").read().splitlines()
    on = start is None
    seen = set()
    for i, l in enumerate(lines):
        if not on:
            if re.search(start, l):
                on = True
            else:
                continue
        if "\t" in l:
            continue
        m = HEAD.match(l)
        if not m:
            continue
        code, title = m.group(1), re.sub(r'\s{2,}.*$', '', m.group(2)).strip()
        if VERBS.match(title) or title.endswith(("continued", "continued)")):
            continue
        if len(title) < 3 or title.lower().startswith(("marks", "hour", "minutes")):
            continue
        depth = code.count(".")
        print(f"{i+1:6} {'  ' * depth}{code}  {title}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None)
