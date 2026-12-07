import {useState} from 'react';
const valor=x=>x===undefined?'Item removido':x===null||x===''?'Não informado':typeof x==='boolean'?(x?'Sim':'Não'):typeof x==='object'?(Array.isArray(x)?x.map(valor).join('; '):Object.entries(x).filter(([k])=>k!=='id').map(([k,v])=>`${k}: ${valor(v)}`).join('; ')):String(x);
const nomes={processos:'Cliente',metas:'Meta',nucleos:'Núcleo',municipios:'Município',planos:'Plano',ordensServico:'Ordem de serviço',etapa:'Etapa',titulo:'Título',concluido:'Concluído',status:'Situação',observacoes:'Observações',nome:'Nome',contato:'Contato',produto:'Produto',valor:'Valor',valor_total:'Valor total',juros:'Juros',multa:'Multa',vencimento:'Vencimento',valor_previsto:'Valor base',valor_liquidado:'Valor pago',pago_em:'Data do pagamento'};
function rotulo(c,dados){
 let atual=dados,titulo='';
 for(const k of c.caminho){atual=Array.isArray(atual)?atual.find(x=>x.id===k):atual?.[k];if(atual&&typeof atual==='object'&&!Array.isArray(atual))titulo=atual.titulo||atual.requerente?.nome||atual.nome||atual.codigo||titulo;}
 const campo=c.caminho.at(-1),nome=/^[0-9a-f-]{36}$/i.test(campo)?'Item':nomes[campo]||campo.replaceAll('_',' ');
 return titulo?`${titulo} — ${nome}`:nome;
}
// `rotular` (opcional) dá o nome do campo quando a tela tem rótulos próprios, como a ficha do cliente.
// Cada campo em conflito é um cartão: o valor de antes, e duas opções grandes
// para tocar. O botão só libera quando todos os campos têm escolha.
const cartao={border:'1px solid var(--line)',borderRadius:12,padding:'10px 12px',margin:'0 0 12px',minWidth:0};
const opcaoEstilo=marcada=>({display:'flex',gap:10,alignItems:'flex-start',padding:'10px 12px',marginTop:8,borderRadius:10,cursor:'pointer',overflowWrap:'anywhere',
 border:marcada?'2px solid var(--primary)':'1px solid var(--line)',background:marcada?'var(--primary-bg, rgba(15,95,91,.08))':'transparent',fontWeight:marcada?650:400});
export default function RevisaoConcorrencia({conflitos,resolver,dados,rotular}){
 const [escolhas,setEscolhas]=useState({}),[ocupado,setOcupado]=useState(false);
 const feitas=conflitos.filter(c=>escolhas[c.chave]).length,faltam=conflitos.length-feitas;
 return <section aria-label="Revisar alterações simultâneas" style={{padding:16,background:'var(--card)',color:'var(--text)'}}>
  <strong>Revisar alterações simultâneas</strong><p>As alterações compatíveis serão mantidas. Escolha apenas os valores que ficaram diferentes.</p>
  {conflitos.map(c=><fieldset key={c.chave} disabled={ocupado} style={cartao}><legend>{rotular?rotular(c):rotulo(c,dados)}</legend>
   <p style={{margin:'2px 0 0',color:'var(--muted)',fontSize:13}}>Base original: {valor(c.base)}</p>
   {[['local','Sua alteração',c.local],['remoto','Valor atual compartilhado',c.remoto]].map(([opcao,nome,v])=><label key={opcao} style={opcaoEstilo(escolhas[c.chave]===opcao)}><input type="radio" name={c.chave} style={{marginTop:3}} checked={escolhas[c.chave]===opcao} onChange={()=>setEscolhas(x=>({...x,[c.chave]:opcao}))}/><span>{`${nome}: ${valor(v)}`}</span></label>)}
  </fieldset>)}
  <p role="status" style={{margin:'0 0 8px',fontSize:13}}>{faltam===0?'Tudo escolhido. Salve para enviar.':`${feitas} de ${conflitos.length} ${conflitos.length===1?'campo escolhido':'campos escolhidos'}. Escolha uma opção em cada campo para continuar.`}</p>
  <button className="btn btn-sm btn-primario" disabled={ocupado||faltam>0} onClick={async()=>{setOcupado(true);try{await resolver(escolhas);}finally{setOcupado(false);setEscolhas({});}}}>{ocupado?'Salvando…':'Salvar escolhas e continuar'}</button>
 </section>;
}
