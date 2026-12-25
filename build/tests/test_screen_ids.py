"""An effect with a live screen draws only while the slot on the pedal's screen holds
its own effect ID, so the ID in its C must be the one in its manifest."""
import json,re,struct,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]

def constants(data):
 """Every 16-bit constant the code loads (MVK .S)."""
 elf=0x14+struct.unpack_from('<I',data,12)[0]
 words=(struct.unpack_from('<I',data,o)[0] for o in range(elf,len(data)-3,4))
 return {(w>>7)&0xffff for w in words if (w>>2)&0x1f==0x0a}

class ScreenIds(unittest.TestCase):
 def test_source_has_the_manifest_id(self):
  seen=0
  for c in sorted((ROOT/'src/custom').glob('*/*.c')):
   text=c.read_text()
   call=re.search(r'\bzv_init\(&st->z, (\w+),',text)
   if not call:continue
   value=re.search(r'#define %s\s+(\d+)u'%call.group(1),text)
   self.assertIsNotNone(value,c.name)
   manifest=next(p for p in (c.parent/'manifest_pedal.json',c.parent/'manifest.json') if p.exists())
   self.assertEqual(int(value.group(1)),json.loads(manifest.read_text())['fxid'],c.name);seen+=1
  self.assertGreaterEqual(seen,16)
 def test_shipped_files_dropped_the_retired_ids(self):
  for name,old,new in (('Droplets',492,422),('Carillon',497,421)):
   data=(ROOT/'dist'/(name+'.ZDL')).read_bytes();self.assertEqual(data[0x40]|data[0x41]<<8,new)
   found=constants(data);self.assertIn(new,found,name);self.assertNotIn(old,found,name)

if __name__=='__main__':unittest.main()
