import { WorkCategory, WorkItem } from '../types';

/**
 * Generates TSV (Tab Separated Values) template text ready to copy into Excel or clipboard
 * Containing columns from No. to REMARK
 */
export function generateTsvTemplateString(
  _categories?: WorkCategory[],
  workItems?: WorkItem[]
): string {
  const headers = [
    'No.',
    'WORK ITEMS / SKEMA STRUKTUR HIERARKI',
    'Keterangan',
    'Type',
    'D1',
    'D2',
    'D3',
    'Panjang',
    'D4',
    'Qty',
    'Satuan',
    'REMARK',
  ];

  const lines: string[] = [headers.join('\t')];

  const sampleItems: Array<{
    no: string;
    desc: string;
    notes: string;
    type: string;
    d1: string;
    d2: string;
    d3: string;
    dLen: string;
    d4: string;
    qty: string;
    unit: string;
    remark: string;
  }> =
    workItems && workItems.length > 0
      ? workItems.map((item) => ({
          no: item.itemNo || '',
          desc: item.description || '',
          notes: item.notes || '',
          type: item.type && item.type !== '-' ? item.type : '',
          d1: item.d1 ? String(item.d1) : '',
          d2: item.d2 ? String(item.d2) : '',
          d3: item.d3 ? String(item.d3) : '',
          dLen: item.dLen ? String(item.dLen) : '',
          d4: item.d4 ? String(item.d4) : '',
          qty: item.qty ? String(item.qty) : '',
          unit: item.unit || '',
          remark: item.remark || '',
        }))
      : [
          { no: '1', desc: 'Pelayanan Docking & Undocking Kapal', notes: '', type: '', d1: '', d2: '', d3: '', dLen: '', d4: '', qty: '1', unit: 'ls', remark: 'Sesuai Kontrak' },
          { no: '1', desc: '[AREA] LAMBUNG KAPAL (HULL AREA)', notes: '', type: '', d1: '', d2: '', d3: '', dLen: '', d4: '', qty: '', unit: '', remark: 'Area Lambung' },
          { no: '1.1', desc: '[SUB-SYSTEM] BOTTOM & SIDE SHELL BLASTING', notes: '', type: '', d1: '', d2: '', d3: '', dLen: '', d4: '', qty: '', unit: '', remark: 'Blasting Sa 2.0' },
          { no: '1.1.1', desc: 'High Pressure Water Jetting & Spot Blasting Sa 2.0', notes: 'Spot Blasting', type: '', d1: '', d2: '', d3: '', dLen: '', d4: '', qty: '450', unit: 'm²', remark: 'Area Bottom' },
          { no: '1', desc: '[AREA] PELAT KULIT LAMBUNG & STRUKTUR BAJA', notes: '', type: '', d1: '', d2: '', d3: '', dLen: '', d4: '', qty: '', unit: '', remark: 'Steel Repair' },
          { no: '1.1', desc: '[SUB-SYSTEM] BOTTOM PLATING FR. 20 - 35', notes: '', type: '', d1: '', d2: '', d3: '', dLen: '', d4: '', qty: '', unit: '', remark: 'Plating Bottom' },
          { no: '1.1.1', desc: 'Ganti Pelat Bottom Lajur A Tebal 12mm BKI Grade A', notes: 'Marine Grade A', type: 'PL', d1: '6000', d2: '1500', d3: '12', dLen: '', d4: '', qty: '2', unit: 'lbr', remark: 'Material Galangan' },
          { no: '1.1.2', desc: 'Ganti Besi Siku Frame Bottom L 75x75x9mm', notes: 'Profil Siku', type: 'EA', d1: '6000', d2: '75', d3: '9', dLen: '', d4: '', qty: '4', unit: 'btg', remark: 'Material Galangan' },
          { no: '1', desc: '[AREA] SISTEM PERPIPAAN KAMAR MESIN', notes: '', type: '', d1: '', d2: '', d3: '', dLen: '', d4: '', qty: '', unit: '', remark: 'Machinery Piping' },
          { no: '1.1', desc: '[SUB-SYSTEM] PIPA SEAWATER COOLING 3" SCH 40', notes: '', type: '', d1: '', d2: '', d3: '', dLen: '', d4: '', qty: '', unit: '', remark: 'Cooling Line' },
          { no: '1.1.1', desc: 'Fabrikasi & Pasang Pipa Galvanis 3" Sch 40', notes: 'Galvanized Sch 40', type: 'PP', d1: '6000', d2: '88.9', d3: '5.49', dLen: '', d4: '', qty: '3', unit: 'btg', remark: 'Ready Stock' },
        ];

  sampleItems.forEach((r) => {
    lines.push(
      [
        r.no,
        r.desc,
        r.notes,
        r.type,
        r.d1,
        r.d2,
        r.d3,
        r.dLen,
        r.d4,
        r.qty,
        r.unit,
        r.remark,
      ].join('\t')
    );
  });

  return lines.join('\n');
}
