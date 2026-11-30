#!/usr/bin/env python3
"""只讀本機匯出；完整紀錄與任何衍生資料只准寫進 repo/資料。"""
import json,pathlib,sys,zipfile,xml.etree.ElementTree as ET
ROOT=pathlib.Path(__file__).resolve().parents[3]
NS={'s':'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
def read_records(source):
 with zipfile.ZipFile(source) as z:
  strings=[]
  if 'xl/sharedStrings.xml' in z.namelist():
   strings=[''.join(x.itertext()) for x in ET.fromstring(z.read('xl/sharedStrings.xml')).findall('s:si',NS)]
  sheets=ET.fromstring(z.read('xl/workbook.xml')).findall('s:sheets/s:sheet',NS)
  result={}
  for i,sheet in enumerate(sheets,1):
   rows=[]; header={}
   for row in ET.fromstring(z.read(f'xl/worksheets/sheet{i}.xml')).findall('s:sheetData/s:row',NS):
    cells={}
    for c in row.findall('s:c',NS):
     col=''.join(ch for ch in c.attrib['r'] if ch.isalpha());v=c.find('s:v',NS)
     val=(strings[int(v.text)] if c.get('t')=='s' and v is not None else ''.join(c.find('s:is',NS).itertext()) if c.get('t')=='inlineStr' else v.text if v is not None else '')
     cells[col]=val
    if not header: header=cells;continue
    # 雲端讀最後欄 JSON，課堂代碼以實際儲存格為準。
    raw=cells.get(next(reversed(header)),'')
    if not str(raw).startswith('{'):continue
    try:r=json.loads(raw)
    except ValueError:continue
    class_col=next((k for k,v in header.items() if v=='課堂代碼'),None)
    r['classCode']=str(cells.get(class_col,r.get('classCode','')) or '').strip()
    rows.append(r)
   result[sheet.get('name')]=rows
  return result
if __name__=='__main__':
 source=pathlib.Path(sys.argv[1] if len(sys.argv)>1 else ROOT/'資料/試算表匯出-1130晚-開始前.xlsx').resolve()
 dest=pathlib.Path(sys.argv[2] if len(sys.argv)>2 else ROOT/'資料/codex模擬30位-work/existing.json').resolve()
 if not source.is_relative_to(ROOT/'資料') or not dest.is_relative_to(ROOT/'資料'):raise SystemExit('真人資料只能在資料資料夾內讀寫')
 dest.parent.mkdir(parents=True,exist_ok=True)
 dest.write_text(json.dumps(read_records(source),ensure_ascii=False))
 print('本機匯出讀取完成；原始紀錄保存在資料內。')
