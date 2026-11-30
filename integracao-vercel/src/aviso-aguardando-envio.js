import {requerRevisaoFila,leituraDivergenteComRecibo} from './estado-sincronizacao.js';
// SYNC-M9: o envio só acontece com o app aberto. Enquanto houver alteração
// guardada neste aparelho e ainda não confirmada pelo servidor (fora as que
// pedem revisão, que já têm aviso próprio), a tela mantém um aviso visível.
const terminal=i=>['confirmado','substituido','dispensado'].includes(i?.estado);
export function avisoAguardandoEnvio(pendencias,{online=true,sessao=true}={}){
 // PEND-04: gravada com recibo e só conferindo a leitura não espera envio.
 const n=(pendencias||[]).filter(i=>i&&!terminal(i)&&!requerRevisaoFila(i)&&!leituraDivergenteComRecibo(i)).length;
 if(!n)return '';
 const quantas=n===1?'1 alteração guardada neste aparelho ainda não foi confirmada pelo servidor':`${n} alterações guardadas neste aparelho ainda não foram confirmadas pelo servidor`;
 if(!online)return `${quantas}. Sem internet: o envio começa quando a conexão voltar, com o app aberto.`;
 if(!sessao)return `${quantas}. Entre de novo nesta conta, conectado, para enviar.`;
 return `${quantas}. Mantenha o app aberto até a confirmação.`;
}
