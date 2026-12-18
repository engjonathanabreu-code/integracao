import test from 'node:test';
import assert from 'node:assert/strict';
import {diaCivilEvento} from '../src/calendario-ocorrencias.js';
// Onda 1 de desempenho: o formatador de dia passou a ser criado uma vez só.
// O resultado precisa ser idêntico ao de um formatador novo a cada chamada.
const referencia=v=>{const d=new Date(v);if(!Number.isFinite(d.getTime()))return '';const p=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d);const g=t=>p.find(x=>x.type===t).value;return `${g('year')}-${g('month')}-${g('day')}`;};
test('diaCivilEvento com formatador único devolve o mesmo dia de antes',()=>{
 const casos=['2026-12-18T02:59:59Z','2026-12-18T03:00:00Z','2026-12-31T23:30:00-03:00','2027-01-01T01:00:00Z','2026-02-29T12:00:00Z','2026-10-15T00:00:00.000Z','2026-06-30T23:59:59+05:00','inválida',''];
 for(const v of casos)assert.equal(diaCivilEvento(v),referencia(v),v);
 for(let h=0;h<48;h++){const v=new Date(Date.UTC(2026,11,31,h,17)).toISOString();assert.equal(diaCivilEvento(v),referencia(v),v);}
 assert.equal(diaCivilEvento('2026-12-18'),'2026-12-18');assert.equal(diaCivilEvento('2026-12-18T10:00'),'2026-12-18');
});
test('hora do calendário: formatador único igual a toLocaleTimeString',()=>{
 const f=new Intl.DateTimeFormat('pt-BR',{hour:'2-digit',minute:'2-digit'});
 for(let m=0;m<24*60;m+=37){const d=new Date(Date.UTC(2026,11,18,0,m));assert.equal(f.format(d),d.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}));}
});
