import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {estadoArmazenamento,pedirProtecao,formatarBytes,orientacaoArmazenamento} from '../src/armazenamento-aparelho.js';

test('PEND-28: medidor lê estimate() e persisted(); falta de API não quebra',async()=>{
 const nav={storage:{estimate:async()=>({usage:5*1024*1024,quota:100*1024*1024}),persisted:async()=>false,persist:async()=>true}};
 const janela={matchMedia:q=>({matches:q==='(display-mode: standalone)'})};
 assert.deepEqual(await estadoArmazenamento({nav,janela}),{usado:5242880,cota:104857600,persistido:false,instalado:true});
 assert.deepEqual(await estadoArmazenamento({nav:{},janela:{}}),{usado:null,cota:null,persistido:null,instalado:false});
 assert.deepEqual(await estadoArmazenamento({nav:{storage:{estimate:async()=>{throw new Error('x');},persisted:async()=>{throw new Error('y');}}},janela:null}),{usado:null,cota:null,persistido:null,instalado:false});
 assert.equal(await estadoArmazenamento({nav:{standalone:true},janela:{}}).then(e=>e.instalado),true,'iPhone: app na Tela de Início');
 assert.equal(await pedirProtecao({nav}),true);
 assert.equal(await pedirProtecao({nav:{}}),false);
});

test('PEND-28: orientação antes de pré-carregar: instalar, proteger ou liberar espaço',()=>{
 assert.equal(orientacaoArmazenamento({persistido:false,instalado:false}).acao,'instalar');
 assert.match(orientacaoArmazenamento({persistido:false,instalado:false}).texto,/instale o aplicativo/);
 assert.equal(orientacaoArmazenamento({persistido:false,instalado:true}).acao,'proteger');
 assert.equal(orientacaoArmazenamento({persistido:true,instalado:true,usado:90,cota:100}).acao,null);
 assert.match(orientacaoArmazenamento({persistido:true,instalado:true,usado:90,cota:100}).texto,/quase cheio/);
 assert.equal(orientacaoArmazenamento({persistido:true,instalado:false,usado:1,cota:100}),null);
 assert.equal(orientacaoArmazenamento({persistido:null,instalado:false}),null,'navegador sem a API: não inventa aviso');
 assert.deepEqual([formatarBytes(512),formatarBytes(1536),formatarBytes(5*1024*1024),formatarBytes(null)],['512 B','1,5 KB','5,0 MB','—']);
});

test('PEND-28: o medidor aparece antes de cada "Pré-carregar" do Campo offline',()=>{
 const pagina=readFileSync(new URL('../src/PaginaCampoOffline.jsx',import.meta.url),'utf8');
 assert.match(pagina,/<ArmazenamentoAparelho \/>\s*<h2[^>]*>Pré-carregar núcleo<\/h2>/);
 assert.match(pagina,/<ArmazenamentoAparelho \/>\s*<h2[^>]*>Pré-carregar remessa<\/h2>/);
});
