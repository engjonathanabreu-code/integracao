/* ---------------- estilos (padrão ERP Integral) ---------------- */
const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap');
.rb.escuro{color-scheme:dark;--tema-superficie:var(--card);--tema-texto:var(--text);--bg:#0B1F1E;--card:#12312F;--line:#1E4744;--line2:#193B39;--muted:#9CB6B3;--primary:#2FB3A8;--primary-2:#39C6BA;--primary-3:#5FD3BF;--text:#E8F3F1;--titulo:#FFFFFF;--danger:#F08A82;--danger-bg:#3A1F1E;--ok:#5FD39B;--ok-bg:#123227;--warning:#E9B457;--warning-bg:#33270F;--pill:#1B403D;--soft:#173B38;--hover:#16403C;--sombra:0 6px 20px rgba(0,0,0,.35)}
.rb.escuro .nav{background:linear-gradient(#0A1B1A,#10322F)}
.rb.escuro .aba[aria-selected="true"],.rb.escuro .btn-primario{color:#07201E}
.rb.escuro .abas-destaque .aba[aria-selected="true"]{color:#07201E}
.rb.escuro .previa-doc,.rb.escuro .previa-timbre{background:#FFFFFF;color:#1b1b1b}
.rb.escuro .mensagem.minha{color:#07201E}
.rb.escuro .topo-janela{color:#07201E}
.rb.escuro .presenca.ligado{box-shadow:0 0 0 3px rgba(34,197,94,.28)}
.rb .mensagens{background:var(--chat-fundo,transparent)}
.rb .mensagem{background:var(--chat-outro,var(--soft));color:var(--chat-texto-outro,inherit)}
.rb .mensagem.minha{background:var(--chat-meu,var(--primary));color:var(--chat-texto-meu,#fff)}
.rb{color-scheme:light;--surface:var(--card);--border:var(--line);--bg:#F4F8F7;--card:#FFFFFF;--line:#D9E6E4;--line2:#E8F0EE;--muted:#566A66;--primary:#0F5F5B;--primary-2:#147A74;--primary-3:#1A9A92;--text:#18302E;--titulo:#102A2A;--danger:#B63A3A;--danger-bg:#F8E5E3;--ok:#1B7B4B;--ok-bg:#E2F3E9;--warning:#8B4A13;--warning-bg:#F8EED8;--pill:#E8F2F1;--soft:#EDF6F5;--hover:#F8FBFA;--sombra:0 5px 18px rgba(15,95,91,.06);
font-family:Inter,system-ui,-apple-system,'Segoe UI',sans-serif;color:var(--text);background:var(--bg);min-height:100vh;font-size:15px;line-height:1.45}
.rb *{box-sizing:border-box}
.rb h1,.rb h2,.rb h3{color:var(--titulo);letter-spacing:-.01em}
.rb .card{background:var(--card);border:1px solid var(--line);border-radius:15px;box-shadow:var(--sombra)}
.rb .btn{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line);background:var(--card);color:var(--primary);padding:8px 13px;border-radius:8px;font:inherit;font-weight:650;font-size:14px;cursor:pointer;transition:background .15s,border-color .15s;white-space:nowrap}
.rb .btn:hover:not(:disabled){border-color:var(--primary-3);background:var(--hover)}
.rb .btn:disabled{opacity:.45;cursor:not-allowed}
.rb .btn-primario{background:var(--primary);border-color:var(--primary);color:#fff}
.rb .btn-primario:hover:not(:disabled){background:var(--primary-2);border-color:var(--primary-2)}
.rb .btn-perigo{color:var(--danger);border-color:#E7C3BF}
.rb .btn-perigo:hover:not(:disabled){background:var(--danger-bg);border-color:var(--danger)}
.rb .btn-sm{padding:5px 10px;font-size:13px}
.rb .btn-link{display:inline-flex;align-items:center;gap:4px;border:none;background:none;padding:2px 0;color:var(--primary-2);font:inherit;font-weight:650;cursor:pointer}
.rb .btn-icone{display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:8px;border:1px solid var(--line);background:var(--card);color:var(--primary);cursor:pointer}
.rb .btn-icone:disabled{opacity:.35;cursor:not-allowed}
.rb button:focus-visible,.rb input:focus-visible,.rb select:focus-visible,.rb textarea:focus-visible,.rb tr:focus-visible{outline:2px solid var(--primary-3);outline-offset:2px}
.rb .inp{width:100%;border:1px solid var(--line);border-radius:10px;padding:8px 10px;font:inherit;font-size:14.5px;background:var(--card);color:var(--text);min-height:38px;transition:border-color .15s,box-shadow .15s}
.rb .inp:focus{outline:none;border-color:var(--primary-3);box-shadow:0 0 0 3px rgba(26,154,146,.12)}
.rb .inp:disabled{background:var(--hover);color:var(--muted)}
.rb .inp.erro{border-color:var(--danger);background:#FDF7F6}
.rb .inp.ia{border-color:var(--primary-3);background:#EEF8F6}
.rb.escuro .inp.erro,.rb.escuro .inp.ia{background:var(--card);color:var(--text)}
.rb .rot{display:block;font-size:13px;font-weight:700;color:var(--muted);margin-bottom:4px}
.rb .ajuda{font-size:12.5px;color:var(--muted);margin-top:3px}
.rb .msg-erro{color:var(--danger);font-size:12.5px;margin-top:3px}
.rb .fg{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}
.rb .grupo-campo{border:1px solid var(--line);border-radius:12px;padding:10px 14px 14px;margin:0;background:var(--hover)}
.rb .grupo-campo legend{font-weight:700;color:var(--titulo);font-size:14px;padding:0 6px}
.rb .tag{display:inline-flex;align-items:center;gap:4px;font-size:12.5px;font-weight:700;padding:3px 9px;border-radius:999px;white-space:nowrap}
.rb .tag-ok{background:var(--ok-bg);color:var(--ok)}
.rb .tag-pend{background:var(--warning-bg);color:var(--warning)}
.rb .tag-bloq{background:var(--danger-bg);color:var(--danger)}
.rb .tag-neutra{background:var(--pill);color:var(--primary-2)}
.rb .rolagem{overflow-x:auto}
.rb table.tab{width:100%;border-collapse:collapse;font-size:14px}
.rb table.tab th{text-align:left;font-weight:700;font-size:11.5px;letter-spacing:.05em;text-transform:uppercase;color:var(--muted);padding:10px 12px;border-bottom:1px solid var(--line);white-space:nowrap}
.rb table.tab td{padding:10px 12px;border-bottom:1px solid var(--line2);vertical-align:top}
.rb table.tab tr:last-child td{border-bottom:none}
.rb table.tab tr.clic{cursor:pointer}
.rb table.tab tr.clic:hover td{background:var(--hover)}
.rb table.tab-form td{padding:6px;vertical-align:middle}
.rb .abas{display:flex;flex-wrap:wrap;gap:4px;border-bottom:1px solid var(--line)}
.rb .aba{padding:10px 14px;border:none;background:none;font:inherit;font-weight:650;color:var(--muted);cursor:pointer;border-bottom:2px solid transparent;margin-bottom:-1px;white-space:nowrap;font-size:14.5px;display:inline-flex;gap:6px;align-items:center}
.rb .abas-destaque{flex-wrap:wrap;gap:6px;border-bottom:none;background:var(--soft);border:1px solid var(--line);border-radius:16px;padding:6px}
.rb .abas-destaque .aba{border-radius:11px;border-bottom:none;margin-bottom:0;padding:9px 13px;background:var(--card);border:1px solid var(--line);color:var(--text);box-shadow:0 1px 2px rgba(15,95,91,.05)}
.rb .abas-destaque .aba:hover{border-color:var(--primary-3);color:var(--primary)}
.rb .abas-destaque .aba[aria-selected="true"]{background:var(--primary);border-color:var(--primary);color:#fff;box-shadow:0 6px 16px rgba(15,95,91,.25)}
.rb .abas-destaque .aba[aria-selected="true"] .conta-aba{background:rgba(255,255,255,.25);color:#fff}
.rb .abas-destaque .aba[aria-selected="true"] .nota-aba{color:rgba(255,255,255,.8)}
@media (max-width:640px){.rb .abas-destaque.abas-ficha{flex-wrap:nowrap;overflow-x:auto;overscroll-behavior-x:contain;scroll-snap-type:x proximity;scrollbar-width:thin;-webkit-overflow-scrolling:touch}.rb .abas-destaque.abas-ficha .aba{flex:none;scroll-snap-align:start}}
.rb .conta-aba{min-width:20px;height:20px;padding:0 6px;border-radius:999px;background:var(--pill);color:var(--primary);font-size:11.5px;font-weight:800;display:inline-flex;align-items:center;justify-content:center}
.rb .nota-aba{font-size:11.5px;font-weight:600;color:var(--muted)}
.rb .aba:hover{color:var(--primary)}
.rb .aba[aria-selected="true"]{color:var(--primary);border-bottom-color:var(--primary)}
.rb .chave{position:relative;display:inline-block;width:38px;height:22px;flex:none}
.rb .chave input{opacity:0;width:0;height:0;position:absolute}
.rb .chave span{position:absolute;inset:0;background:#C7D6D4;border-radius:999px;transition:background .15s;cursor:pointer}
.rb .chave span:before{content:"";position:absolute;width:16px;height:16px;left:3px;top:3px;background:var(--card);border-radius:999px;transition:transform .15s}
.rb .chave input:checked+span{background:var(--primary-3)}
.rb .chave input:checked+span:before{transform:translateX(16px)}
.rb .chave input:focus-visible+span{outline:2px solid var(--primary-3);outline-offset:2px}
.rb .chave input:disabled+span{opacity:.5;cursor:not-allowed}

.rb .app{display:grid;grid-template-columns:245px minmax(0,1fr);min-height:100vh}
.rb .nav{background:linear-gradient(#0D4D49,#0F625D);color:#fff;display:flex;flex-direction:column;padding:20px 14px 16px;position:sticky;top:0;height:100vh;overflow-y:auto}
.rb .nav-item{display:flex;align-items:center;gap:10px;width:100%;padding:10px 12px;border-radius:10px;border:none;background:transparent;color:#fff;font:inherit;font-size:15.5px;font-weight:600;cursor:pointer;text-align:left}
.rb .nav-item:hover{background:rgba(255,255,255,.08)}
.rb .nav-item[aria-current="page"]{background:rgba(255,255,255,.14);font-weight:650}
.rb .nav-grupo{font-size:11.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:rgba(255,255,255,.55);padding:16px 12px 6px}
.rb .nav .btn-nav{width:100%;justify-content:center;background:#E8F2F1;color:var(--primary);border:none}
.rb .topo{background:var(--card);border-bottom:1px solid var(--line);display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 26px;position:sticky;top:0;z-index:30}
.rb .topo h2{margin:0;font-size:22px;font-weight:700}
.rb .topo-titulo{display:flex;align-items:center;gap:8px;min-width:0;flex:1}
.rb .topo-titulo h2{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rb .topo-acoes{display:flex;align-items:center;flex-wrap:nowrap;gap:8px;flex-shrink:0;white-space:nowrap}
.rb .topo-acoes>div{display:flex;flex-shrink:0}
.rb .topo-acoes .btn-icone{border-radius:10px;color:var(--primary);background:var(--card)}
.rb .topo-acoes .btn-icone:hover:not(:disabled){background:var(--pill)}
@media(max-width:640px){.rb .topo{gap:8px;padding:10px 12px}.rb .topo h2{font-size:18px}.rb .topo-acoes{gap:6px}.rb .topo-acoes .pill-papel{display:none}.rb .topo-acoes .pill-offline{padding:8px}.rb .topo-acoes .pill-offline span{display:none}}

.rb .pill-papel{background:var(--pill);color:var(--primary);font-weight:700;font-size:13px;padding:5px 11px;border-radius:8px}
.rb .btn-menu{display:none}
.rb .contem{width:100%;max-width:1720px;margin:0 auto;padding:24px 28px 110px}
.rb .contem.largo{max-width:none;padding-left:22px;padding-right:22px}
.rb .cabeca{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:12px;margin:4px 0 18px}
.rb .cabeca h1{font-size:26px;margin:0;line-height:1.15}
.rb .cabeca p{margin:4px 0 0;color:var(--muted);max-width:70ch}

.rb .trilha{position:relative;display:grid;grid-template-columns:repeat(var(--n,8),minmax(0,1fr))}
.rb .trilha .eixo,.rb .trilha .eixo-feito{position:absolute;left:calc(100% / (2 * var(--n,8)));top:28px;height:3px;border-radius:2px}
.rb .trilha .eixo{right:calc(100% / (2 * var(--n,8)));background:var(--line)}
.rb .trilha .eixo-feito{background:var(--primary);transition:width .7s ease}
.rb .estaca{position:relative;display:flex;flex-direction:column;align-items:center;text-align:center;padding:0 4px}
.rb .marco{position:relative;width:58px;height:58px;border-radius:999px;display:flex;align-items:center;justify-content:center;background:var(--pill);color:#8FA7A4;border:2px solid transparent;flex:none}
.rb .estaca.feita .marco{background:var(--primary);color:#fff}
.rb .estaca.atual .marco{background:var(--card);color:var(--primary);border-color:var(--primary);box-shadow:0 0 0 6px rgba(26,154,146,.14)}
.rb .estaca.atual.bloq .marco{border-color:var(--warning);box-shadow:0 0 0 6px rgba(184,121,18,.13)}
.rb .selo{position:absolute;right:-5px;top:-5px;min-width:21px;height:21px;border-radius:999px;background:var(--warning);color:#fff;font-size:11.5px;font-weight:800;display:flex;align-items:center;justify-content:center;padding:0 5px;border:2px solid #fff}
.rb .estaca.feita .selo{background:var(--ok)}
.rb .estaca .nome{margin-top:10px;font-weight:700;font-size:13.5px;line-height:1.2;color:var(--titulo)}
.rb .estaca.futura .nome{color:var(--muted);font-weight:600}
.rb .estaca .sub{font-size:12px;color:var(--muted);margin-top:2px}
.rb .barra-etapas{display:flex;gap:2px;height:10px;border-radius:999px;overflow:hidden;background:var(--line2);min-width:150px}
.rb .barra-etapas>span{min-width:4px}
.rb .quadro{display:flex;gap:12px;overflow-x:auto;padding-bottom:6px}
.rb .quadro-col{min-width:220px;width:220px;background:var(--soft);border:1px solid var(--line);border-radius:15px;padding:10px;flex:none}
.rb .cartao{display:block;background:var(--card);border:1px solid var(--line);border-radius:10px;padding:9px 11px;cursor:pointer;text-align:left;width:100%;font:inherit;color:inherit;margin-top:8px}
.rb .cartao:hover{border-color:var(--primary-3)}
.rb .layout-proc{display:grid;grid-template-columns:minmax(0,1fr) 360px;gap:18px;align-items:start}
@media (min-width:1500px){.rb .layout-proc{grid-template-columns:minmax(0,1fr) 400px;gap:22px}}
.rb .lateral{position:sticky;top:82px}
.rb .barra-salvar{position:fixed;left:245px;right:0;bottom:0;background:var(--text);color:var(--bg);z-index:40;padding-bottom:env(safe-area-inset-bottom,0px)}
.rb div.contem{padding-bottom:calc(110px + env(safe-area-inset-bottom,0px))}
.rb .toast{position:fixed;bottom:88px;left:calc(50% + 122px);transform:translateX(-50%);background:var(--text);color:var(--bg);padding:11px 16px;border-radius:10px;font-size:14px;z-index:90;max-width:92vw;box-shadow:0 10px 30px rgba(15,95,91,.25)}
.rb .toast-erro{display:flex;align-items:flex-start;gap:10px;padding-right:8px}.rb .toast-fechar{flex:none;display:inline-flex;align-items:center;justify-content:center;min-width:32px;min-height:32px;margin:-6px 0;border:0;border-radius:8px;background:transparent;color:inherit;cursor:pointer}.rb .toast-fechar:hover{background:rgba(127,127,127,.25)}
@media (max-width:640px){.rb .toast-fechar{min-width:44px;min-height:44px;margin:-11px 0}}
.rb .modal-fundo{position:fixed;inset:0;background:rgba(16,42,42,.45);display:flex;align-items:center;justify-content:center;z-index:80;padding:16px}
.rb .modal{width:100%;max-height:92vh;overflow-y:auto;background:var(--card);border-radius:18px;padding:22px;box-shadow:0 24px 70px rgba(15,95,91,.25)}
.rb .modal:focus{outline:none}
.rb .modal-rodape{position:sticky;bottom:-22px;z-index:2;margin:0 -22px -22px;padding:12px 22px 16px;background:var(--card);border-top:1px solid var(--line2);border-radius:0 0 18px 18px}
.rb .girando{animation:girar 1s linear infinite}
.rb .sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);border:0}
.rb .grade-lote{background-color:var(--bg);background-image:linear-gradient(rgba(20,122,116,.07) 1px,transparent 1px),linear-gradient(90deg,rgba(20,122,116,.07) 1px,transparent 1px);background-size:46px 46px}
@keyframes girar{to{transform:rotate(360deg)}}
/* Acabamento geral: respiro entre textos, ícones sempre alinhados e do mesmo tamanho */
.rb .linha-requisito{gap:14px;padding:12px 0}
.rb .linha-requisito .ajuda{display:block;margin-top:3px;line-height:1.4}
.rb .linha-requisito > span:first-child{display:flex;flex-direction:column;gap:1px}
.rb .linha-requisito .btn-icone{width:34px;height:34px}
.rb .btn svg,.rb .aba svg,.rb .tag svg,.rb .nav-item svg,.rb .btn-icone svg,.rb .acao-grande svg{flex:none}
.rb .btn svg{margin-right:-1px}
.rb .tag{gap:5px;padding:4px 10px}
.rb .tag svg{margin-left:-1px}
.rb .aba{gap:7px}
.rb .btn-link{display:inline-flex;align-items:center;gap:5px}
.rb .rot{display:block;margin-bottom:5px}
.rb .fg{gap:14px}
.rb .indicador{gap:3px}
.rb section.card + section.card{margin-top:0}
.rb .item-campo{gap:14px;padding:12px 0}
.rb .item-campo .ajuda{margin-top:3px}
.rb .cartao-usuario .tag,.rb .cartao-unidade .tag{margin-top:0}
.rb .acao-grande{gap:12px}
.rb .migalhas{gap:6px;align-items:center}
.rb .titulo-bloco{letter-spacing:.05em}
.rb h1{line-height:1.2}
.rb h2,.rb h3{line-height:1.3}
.rb .foto-vazia.foto-pendente{background:var(--primary);border:2px solid var(--primary-3);color:#fff;font-weight:700;font-size:15.5px;min-height:170px;box-shadow:0 6px 18px rgba(15,95,91,.25)}
.rb .foto-vazia.foto-pendente:hover:not(:disabled){background:var(--primary-2)}
@media (max-width:640px){.rb .barra-salvar .btn{flex:1 1 46%;justify-content:center}}
.rb .linha-requisito{display:flex;flex-wrap:wrap;align-items:center;gap:12px;padding:10px 0;border-top:1px solid var(--line2)}
.rb .linha-requisito:first-of-type{border-top:none}
.rb .linha-requisito.desligado{opacity:.55}
.rb .linha-requisito .inp{max-width:420px}
.rb .estrela-lider{color:var(--primary-3);fill:var(--primary-3);flex:none}
.rb .lista-arquivos{display:flex;flex-direction:column;gap:4px;margin-top:8px}
.rb .item-arquivo{display:flex;align-items:center;gap:7px;background:var(--hover);border-radius:9px;padding:6px 9px;font-size:13.5px}
.rb .resumo-lote{display:flex;flex-direction:column;gap:5px;margin-top:12px;padding:11px 13px;border:1px solid var(--line2);border-left:3px solid var(--primary-3);border-radius:12px}
.rb .linha-lote{display:flex;align-items:center;gap:7px;font-size:13.5px}
.rb .linha-analise{display:flex;align-items:flex-start;gap:7px;font-size:14px;padding:3px 0}
.rb .cartao-tema{display:flex;flex-direction:column;gap:6px;align-items:flex-start;padding:14px;text-align:left;font:inherit;color:inherit;cursor:pointer;border:1px solid var(--line)}
.rb .cartao-tema.ativo{border-color:var(--primary);box-shadow:0 0 0 2px rgba(26,154,146,.25)}
.rb .amostra-tema{display:flex;width:100%;height:64px;border-radius:10px;overflow:hidden;border:1px solid var(--line2)}
.rb .amostra-tema .amostra-menu{width:26%;background:linear-gradient(#0D4D49,#0F625D)}
.rb .amostra-tema .amostra-corpo{flex:1;background:#F4F8F7;display:flex;flex-direction:column;gap:5px;padding:8px}
.rb .amostra-tema .amostra-corpo span{height:9px;border-radius:4px;background:#fff;border:1px solid #E3EDEB}
.rb .amostra-tema.escuro .amostra-menu{background:linear-gradient(#0A1B1A,#10322F)}
.rb .amostra-tema.escuro .amostra-corpo{background:#0B1F1E}
.rb .amostra-tema.escuro .amostra-corpo span{background:#12312F;border-color:#1E4744}
.rb .linha-cor{display:flex;align-items:center;gap:8px}
.rb .entrada-cor{width:46px;height:34px;border:1px solid var(--line);border-radius:9px;background:var(--card);padding:2px;cursor:pointer}
.rb .marca-lateral{display:flex;align-items:center;justify-content:center;width:100%;padding:4px 6px 20px}
.rb .marca-integral{display:flex;justify-content:center;width:100%;padding:6px 10px 14px;border:none;background:none;cursor:pointer;border-radius:12px;border-bottom:1px solid rgba(255,255,255,.14);margin-bottom:14px}
.rb .marca-integral:hover{background:rgba(255,255,255,.07)}
.rb .marca-integral:focus-visible{outline:2px solid rgba(255,255,255,.6);outline-offset:2px}
.rb .bolha-respirar{display:inline-flex;align-items:center;justify-content:center;width:120px;height:120px;border-radius:999px;background:var(--soft);color:var(--primary);border:2px solid var(--primary-3);transition:transform 3s ease-in-out,background 3s ease-in-out}
.rb .bolha-respirar.parada{transform:scale(1)}
.rb .bolha-respirar.enchendo{transform:scale(1.35);background:var(--primary);color:#fff}
.rb .bolha-respirar.segurando{transform:scale(1.35);background:var(--primary);color:#fff}
.rb .bolha-respirar.esvaziando{transform:scale(.85);background:var(--soft);color:var(--primary)}
.rb .bolha-respirar.enchendo{animation:pausa-inspirar 3s ease-in-out both}
.rb .bolha-respirar.esvaziando{animation:pausa-soltar 3s ease-in-out both}
@keyframes pausa-inspirar{from{transform:scale(.85)}to{transform:scale(1.35)}}
@keyframes pausa-soltar{from{transform:scale(1.35)}to{transform:scale(.85)}}
@media (prefers-reduced-motion:reduce){.rb .bolha-respirar{transition:none;animation:none}}
.rb .previa-timbre{margin-top:10px;border:1px solid var(--line2);border-radius:10px;background:var(--card);padding:6px;overflow:hidden}
.rb .previa-timbre img{width:100%;display:block}
.rb .lista-orientacoes{margin:0;padding-left:20px;display:flex;flex-direction:column;gap:7px;font-size:14.5px;color:var(--text)}
.rb .grade-marcadores{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:6px}
.rb .marcador{display:flex;flex-direction:column;gap:1px;background:var(--hover);border-radius:9px;padding:6px 9px}
.rb .marcador code{font-size:12.5px;color:var(--primary);font-weight:700}
.rb .opcao-representante{display:flex;align-items:flex-start;gap:10px;border:1px solid var(--line);border-radius:12px;padding:10px 12px;cursor:pointer}
.rb .opcao-representante:hover{border-color:var(--primary-3)}
.rb .sinal-pendente{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:999px;background:var(--warning-bg);color:var(--warning);font-weight:800;font-size:13px;flex:none;border:1px solid #EAD3A2}
.rb .sinal-pendente.pequeno{width:18px;height:18px;font-size:11.5px}
.rb .linha-pendencia{display:flex;align-items:center;gap:9px;padding:6px 0;cursor:pointer}
.rb .linha-pendencia + .linha-pendencia{border-top:1px dashed var(--line2)}
.rb .presenca{width:9px;height:9px;border-radius:999px;background:var(--line);border:1px solid var(--line2);flex:none}
.rb .presenca.ligado{background:#22C55E;border-color:#16A34A;box-shadow:0 0 0 3px rgba(34,197,94,.18)}
.rb .janela-chat{position:fixed;z-index:80;width:330px;display:flex;flex-direction:column;background:var(--card);border:1px solid var(--line);border-radius:14px;box-shadow:0 18px 44px rgba(15,95,91,.28);overflow:hidden}
.rb .janela-chat.minimizada{width:270px}
.rb .topo-janela{display:flex;align-items:center;gap:8px;padding:9px 10px;background:var(--primary);color:#fff;cursor:grab;touch-action:none;font-size:14px}
.rb .topo-janela:active{cursor:grabbing}
.rb .topo-janela .conta-aba{background:rgba(255,255,255,.25);color:#fff}
.rb .btn-janela{width:26px;height:26px;border:none;border-radius:8px;background:rgba(255,255,255,.14);color:#fff;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;flex:none}
.rb .btn-janela:hover{background:rgba(255,255,255,.28)}
.rb .mensagens-janela{max-height:270px;padding:10px 12px;gap:6px}
.rb .mensagens-janela .mensagem{font-size:13.5px;max-width:88%}
@media (max-width:640px){.rb .janela-chat{left:8px!important;right:8px;width:auto;top:auto!important;bottom:8px}}
.rb .bloco-modal{margin-top:16px;padding:14px 16px;border:1px solid var(--line2);border-left:3px solid var(--primary-3);border-radius:14px;background:linear-gradient(180deg,rgba(26,154,146,.045),rgba(26,154,146,0) 60%);box-shadow:0 1px 2px rgba(15,95,91,.05)}
.rb .bloco-modal.historico{background:var(--hover);border-left-color:var(--line)}
.rb .titulo-bloco{display:flex;align-items:center;gap:8px;font-size:12.5px;font-weight:800;text-transform:uppercase;letter-spacing:.06em;color:var(--primary);margin:0 0 10px}
.rb .conta-bloco{background:var(--pill);color:var(--primary);border-radius:999px;padding:1px 8px;font-size:11.5px;letter-spacing:0}
.rb .obs-modal{margin:14px 0 0;padding:12px 14px;background:var(--hover);border-radius:12px;color:var(--text);font-size:14.5px}
.rb .linha-comentario{padding:9px 0}
.rb .linha-comentario + .linha-comentario{border-top:1px solid var(--line2)}
.rb .linha-historico{display:flex;gap:9px;align-items:flex-start;font-size:13px;color:var(--text);padding:6px 0}
.rb .linha-historico + .linha-historico{border-top:1px dashed var(--line2)}
.rb .ponto-historico{width:7px;height:7px;border-radius:999px;background:var(--primary-3);margin-top:6px;flex:none}
@media (min-width:1500px){
  .rb .grade-metas{grid-template-columns:repeat(auto-fill,minmax(240px,1fr))}
  .rb .grade-indicadores{grid-template-columns:repeat(auto-fit,minmax(190px,1fr))}
  .rb .grade-painel{grid-template-columns:repeat(auto-fit,minmax(420px,1fr))}
  .rb .grade-unidades{grid-template-columns:repeat(auto-fill,minmax(300px,1fr))}
  .rb .acoes-nucleo{grid-template-columns:repeat(auto-fit,minmax(260px,1fr))}
}
@media (min-width:1900px){
  .rb .grade-painel{grid-template-columns:repeat(auto-fit,minmax(520px,1fr))}
  .rb .layout-home{grid-template-columns:minmax(0,1.45fr) minmax(0,1fr)}
}
.rb .previa-doc{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:26px 30px;max-height:58vh;overflow-y:auto;font-family:Georgia,'Times New Roman',serif;font-size:14px;line-height:1.6;color:#1b1b1b}
.rb .previa-doc h1{font-family:inherit;letter-spacing:.02em}
.rb .mapa{position:relative;border:1px solid var(--line);border-radius:16px;overflow:hidden;background:#dfe7e6;box-shadow:var(--sombra)}
.rb .mapa-tela{position:relative;width:100%;overflow:hidden;cursor:grab;touch-action:none;background:#cfdbd9}
.rb .mapa-tela:active{cursor:grabbing}
.rb .mapa-tela.colocando{cursor:crosshair}
.rb .pino{position:absolute;transform:translate(-50%,-100%);display:flex;flex-direction:column;align-items:center;gap:2px;border:none;background:none;color:#fff;cursor:pointer;padding:0;filter:drop-shadow(0 2px 3px rgba(0,0,0,.5))}
.rb .pino svg{color:#B63A3A;fill:#fff}
.rb .pino.destacado svg{color:var(--primary)}
.rb .rotulo-pino{background:rgba(16,40,38,.82);color:#fff;font-size:10.5px;font-weight:700;border-radius:6px;padding:1px 5px;white-space:nowrap}
.rb .controles-mapa{position:absolute;top:10px;right:10px;display:flex;flex-direction:column;gap:6px;z-index:5}
.rb .controles-mapa .btn{min-width:34px;justify-content:center;background:var(--card)}
.rb .credito-mapa{position:absolute;bottom:6px;left:8px;background:rgba(255,255,255,.82);color:#333;font-size:10.5px;border-radius:6px;padding:2px 6px}
.rb .barra-formato{display:flex;flex-wrap:wrap;align-items:center;gap:5px}
.rb .inp-mini{height:30px;padding:0 8px;font-size:12.5px;border-radius:8px;width:auto;min-width:96px}
.rb .painel-emojis{position:absolute;bottom:34px;left:0;z-index:40;display:grid;grid-template-columns:repeat(5,1fr);gap:3px;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:8px;box-shadow:0 12px 30px rgba(15,95,91,.18)}
.rb .painel-emojis button{border:none;background:none;font-size:18px;cursor:pointer;border-radius:8px;padding:3px}
.rb .painel-emojis button:hover{background:var(--hover)}
.rb .lista-msg{margin:2px 0;padding-left:18px}
.rb .cabeca-coluna{display:flex;align-items:center;gap:8px;padding-bottom:8px;border-bottom:2px solid var(--line2)}
.rb .icone-coluna{width:28px;height:28px;border-radius:9px;background:var(--pill);color:var(--primary);display:inline-flex;align-items:center;justify-content:center;flex:none}
.rb .contagem-coluna{background:var(--soft);color:var(--primary);font-weight:800;font-size:12px;border-radius:999px;padding:2px 8px}
.rb .quadro-cheio{flex-wrap:nowrap}
@media (min-width:1500px){.rb .quadro-cheio{flex-wrap:wrap}}
.rb .item-checklist{display:flex;align-items:center;gap:8px;margin-top:6px}
.rb .item-checklist .inp{flex:1}
.rb .linha-checklist label{flex:1;display:flex;flex-wrap:wrap;align-items:center;align-self:stretch}
@media (max-width:640px){.rb .linha-checklist{min-height:44px}.rb .linha-checklist input[type=checkbox],.rb .item-checklist input[type=checkbox]{width:24px!important;height:24px!important;flex:none}.rb .modal .btn-icone{width:44px;height:44px;flex:none}.rb .modal .btn{min-height:44px}.rb .modal label.tag{min-height:44px}}
.rb .lista-flutuante{position:absolute;left:0;right:0;top:100%;z-index:30;border-radius:12px;border-top:1px solid var(--line);box-shadow:0 12px 30px rgba(15,95,91,.18)}
.rb .campo-busca{display:flex;align-items:center;gap:8px;border:1px solid var(--line);border-radius:12px;padding:0 10px;background:var(--card);color:var(--muted)}
.rb .campo-busca .inp{border:none;padding-left:0;background:none}
.rb .campo-busca .inp:focus{box-shadow:none}
.rb .lista-busca{display:flex;flex-direction:column;max-height:190px;overflow-y:auto;border:1px solid var(--line);border-top:none;border-radius:0 0 12px 12px;background:var(--card)}
.rb .item-busca{text-align:left;border:none;background:none;padding:8px 12px;font:inherit;color:inherit;cursor:pointer;border-top:1px solid var(--line2)}
.rb .item-busca:hover{background:var(--hover)}
.rb .item-busca.ativo{background:var(--soft);font-weight:650}
.rb .escolhido-busca{display:flex;align-items:center;gap:10px;border:1px solid var(--line);border-radius:12px;padding:9px 12px;background:var(--soft)}
.rb .cartao-usuario{padding:14px}
.rb .avatar-usuario{width:38px;height:38px;border-radius:999px;background:var(--primary);color:#fff;display:inline-flex;align-items:center;justify-content:center;font-weight:800;font-size:13.5px;flex:none}
.rb .bloco-semana.separado{margin-top:14px;padding-top:12px;border-top:2px solid var(--line)}
.rb .faixa-especifica{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;background:var(--soft);border:1px solid var(--line);border-radius:14px;padding:12px 14px}
.rb .icone-status{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:999px;flex:none}
.rb .cabeca-municipio{display:flex;align-items:center;gap:10px;width:100%;padding:12px 14px;border:none;background:var(--card);font:inherit;color:inherit;cursor:pointer;text-align:left}
.rb .cabeca-municipio:hover{background:var(--hover)}
.rb .linha-etapa{position:relative;gap:8px}
.rb .linha-etapa.arrastando{opacity:.45}
.rb .linha-etapa.alvo-antes::before,.rb .linha-etapa.alvo-depois::after{content:"";position:absolute;left:10px;right:10px;height:4px;border-radius:4px;background:var(--primary-3)}
.rb .linha-etapa.alvo-antes::before{top:-5px}
.rb .linha-etapa.alvo-depois::after{bottom:-5px}
.rb .linha-etapa-corpo{display:flex;align-items:center;gap:12px;flex:1;min-width:0;border:none;background:none;padding:0;font:inherit;color:inherit;cursor:pointer;text-align:left}
.rb .meta-card.compacto .meta-card-corpo{gap:4px;padding:9px 11px}
.rb .meta-card.compacto .meta-icone{width:26px;height:26px;border-radius:8px}
.rb .meta-card.compacto strong{font-size:14px;line-height:1.25;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.rb .meta-card.compacto .meta-card-rodape{border-top:none;padding-top:2px;font-size:12px}
.rb .meta-card.compacto .tag{font-size:11.5px;padding:2px 7px}
.rb .meta-acao-compacta{align-self:flex-start;font-size:11px;font-weight:650;color:var(--primary);background:var(--pill);padding:3px 7px;border-radius:6px}
.rb .agenda-horas{overflow-x:hidden}
.rb .agenda-cabecalho,.rb .faixa-prazos,.rb .corpo-agenda{display:grid;gap:4px;min-width:0}
.rb .cabecalho-dia{display:flex;flex-direction:column;align-items:center;border:none;background:none;border-radius:10px;padding:6px 2px;font:inherit;color:var(--text);cursor:pointer}
.rb .cabecalho-dia span{font-size:11px;color:var(--muted);text-transform:uppercase;letter-spacing:.04em}
.rb .cabecalho-dia strong{font-size:15px;color:var(--titulo)}
.rb .cabecalho-dia.hoje strong{color:var(--primary)}
.rb .cabecalho-dia.escolhido{background:var(--soft);box-shadow:inset 0 -3px 0 var(--primary)}
.rb .faixa-prazos{border-top:1px solid var(--line2);border-bottom:1px solid var(--line2);padding:4px 0;margin-bottom:4px}
.rb .celula-prazo{display:flex;flex-direction:column;gap:3px;min-height:10px}
.rb .chip-prazo{border:none;border-radius:6px;color:#fff;font:inherit;font-size:11px;font-weight:600;padding:3px 6px;text-align:left;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rb .corpo-agenda{position:relative;max-height:min(70vh,860px);overflow-y:auto}
.rb .coluna-horas{display:flex;flex-direction:column}
.rb .marca-hora{height:52px;font-size:11px;color:var(--muted);text-align:right;padding-right:6px}
.rb .coluna-dia{position:relative;border-left:1px solid var(--line2)}
.rb .coluna-dia.hoje{background:rgba(26,154,146,.05)}
.rb .linha-hora{display:block;height:52px;border-bottom:1px solid var(--line2)}
.rb .bloco-evento{position:absolute;left:3px;right:3px;border:none;border-radius:8px;color:#fff;font:inherit;font-size:11.5px;line-height:1.25;padding:4px 6px;text-align:left;cursor:pointer;overflow:hidden}
.rb .bloco-evento strong{display:block;font-size:11px;opacity:.9}
.rb .meta-card{position:relative;display:flex;background:var(--card);border:1px solid var(--line);border-radius:14px;box-shadow:var(--sombra);overflow:hidden}
.rb .meta-card.atrasada{border-left:4px solid var(--danger)}
.rb .meta-card:hover{border-color:var(--primary-3)}
.rb .meta-card-corpo{display:flex;flex-direction:column;gap:7px;flex:1;min-width:0;text-align:left;background:none;border:none;padding:13px 14px;font:inherit;color:inherit;cursor:pointer}
.rb .meta-card-topo{display:flex;align-items:flex-start;gap:10px}
.rb .meta-icone{width:34px;height:34px;border-radius:10px;background:var(--pill);color:var(--primary);display:inline-flex;align-items:center;justify-content:center;flex:none}
.rb .meta-obs{font-size:13.5px;color:var(--text);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.rb .meta-card-rodape{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;border-top:1px solid var(--line2);padding-top:7px}
.rb .chip-setor{background:var(--soft);color:var(--primary);font-size:12px;font-weight:700;border-radius:999px;padding:3px 9px}
.rb .meta-resp{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rb .meta-arrastavel,.rb .meta-arrastavel .meta-card-corpo{cursor:grab}
.rb .meta-arrastavel:active,.rb .meta-arrastavel:active .meta-card-corpo{cursor:grabbing}
.rb .meta-destino{outline:2px solid var(--meta-setor-cor);outline-offset:3px}
.rb .ordem-card{display:flex;flex-direction:column;gap:4px;padding:10px 8px;border-left:1px solid var(--line2);background:var(--hover)}
.rb .ordem-card .btn-icone{width:28px;height:26px}
.rb .grade-icones{display:flex;flex-wrap:wrap;gap:6px}
.rb .opcao-icone{width:40px;height:40px;border:1px solid var(--line);border-radius:10px;background:var(--card);color:var(--muted);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;font:inherit}
.rb .opcao-icone:hover{border-color:var(--primary-3);color:var(--primary)}
.rb .opcao-icone.ativa{background:var(--primary);border-color:var(--primary);color:#fff}
.rb .grade-calendario.compacta .dia-cal{height:128px;min-height:128px;max-height:128px;padding:4px 2px}
.rb .grade-calendario.compacta .numero-dia{font-size:11.5px}
.rb .grade-metas{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px}
.rb .meta-card{display:flex;flex-direction:column;gap:5px;text-align:left;background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px;font:inherit;color:inherit;cursor:pointer;box-shadow:var(--sombra)}
.rb .meta-card:hover{border-color:var(--primary-3)}
.rb .acao-meta{align-self:flex-start;margin-top:4px;background:var(--primary);color:#fff;border-radius:8px;padding:5px 12px;font-size:13px;font-weight:700}
.rb .acao-meta.pendente{background:var(--warning-bg);color:var(--warning)}
.rb .pilula-semana{display:inline-flex;flex-direction:column;line-height:1.15;background:var(--pill);color:var(--primary);border-radius:10px;padding:6px 14px;min-width:190px;text-align:center}
.rb .pilula-semana span{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;opacity:.8}
.rb .cartao-titulo{display:flex;flex-direction:column;gap:2px;width:100%;text-align:left;border:none;background:none;padding:0;font:inherit;color:inherit;cursor:pointer}
.rb .layout-calendario{display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:16px;align-items:start}
.rb .filtros-calendario{display:flex;flex-wrap:wrap;align-items:flex-end;gap:12px;margin-bottom:12px}
.rb .filtros-calendario>div{flex:1 1 180px;min-width:0}
.rb .grade-calendario{display:grid;grid-template-columns:repeat(7,1fr);gap:4px}
.rb .cabecalho-calendario{margin-bottom:4px;font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:var(--muted);text-align:center}
.rb .dia-cal{display:flex;flex-direction:column;align-items:center;gap:3px;height:168px;min-height:168px;max-height:168px;min-width:0;overflow:hidden;box-sizing:border-box;padding:6px 4px;border:1px solid var(--line2);border-radius:10px;background:var(--card);font:inherit;color:inherit;cursor:pointer}
.rb .dia-cal:hover{border-color:var(--primary-3)}
.rb .dia-cal.fora{opacity:.45}
.rb .dia-cal.hoje .numero-dia{background:var(--primary);color:#fff;border-radius:999px;width:22px;height:22px;display:inline-flex;align-items:center;justify-content:center}
.rb .dia-cal.escolhido{border-color:var(--primary);box-shadow:0 0 0 2px rgba(26,154,146,.25)}
.rb .evento-resumo-dia{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere;white-space:normal;text-align:left;width:100%;height:30px;flex:none;line-height:13px;font-size:10px;padding:2px 3px;box-sizing:border-box;border-radius:3px;color:white}
.rb .numero-dia{font-size:13px;font-weight:700;color:var(--titulo)}
.rb .risco-evento{width:100%;height:5px;border-radius:3px}
.rb .linha-etapa{display:flex;align-items:center;gap:12px;padding:12px 14px;text-align:left;font:inherit;color:inherit;cursor:pointer;border:1px solid var(--line)}
.rb .linha-etapa:hover{border-color:var(--primary-3)}
.rb .numero-etapa{width:30px;height:30px;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;font-weight:800;font-size:13.5px;flex:none}
.rb .layout-chat{display:grid;grid-template-columns:300px minmax(0,1fr);gap:16px;align-items:start}
.rb .lista-conversas{padding:6px;max-height:70vh;overflow-y:auto}
.rb .conversa{display:flex;flex-direction:column;gap:2px;width:100%;text-align:left;border:none;background:none;padding:10px;border-radius:10px;font:inherit;color:inherit;cursor:pointer}
.rb .conversa:hover{background:var(--hover)}
.rb .conversa.ativa{background:var(--soft);box-shadow:inset 3px 0 0 var(--primary)}
.rb .mensagens{flex:1;display:flex;flex-direction:column;gap:8px;padding:14px 16px;overflow-y:auto;max-height:min(60vh,720px)}
.rb .mensagem{display:flex;flex-direction:column;gap:2px;align-self:flex-start;max-width:78%;background:var(--soft);border-radius:14px 14px 14px 4px;padding:8px 12px;font-size:14.5px}
.rb .mensagem.minha{align-self:flex-end;background:var(--primary);color:#fff;border-radius:14px 14px 4px 14px}
.rb .mensagem.minha .hora-msg{color:rgba(255,255,255,.75)}
.rb .hora-msg{font-size:11px;color:var(--muted)}
@media (max-width:900px){.rb .layout-calendario,.rb .layout-chat{grid-template-columns:1fr}.rb .lista-conversas{max-height:230px}}
.rb .codigo-unidade{display:inline-flex;align-items:center;font-weight:800;font-size:17px;letter-spacing:.03em;color:var(--primary);background:var(--pill);border-radius:8px;padding:4px 10px}
.rb .memorial-texto{font-family:ui-monospace,'SFMono-Regular',Menlo,Consolas,monospace;font-size:13.5px;line-height:1.55;resize:vertical;min-height:140px}
.rb .salvar-flutuante{position:sticky;bottom:12px;z-index:20;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;background:var(--text);color:var(--bg);border-radius:14px;padding:10px 14px;box-shadow:0 10px 30px rgba(15,95,91,.25)}
.rb .offline{max-width:980px;margin:0 auto;padding:18px 18px 150px}
.rb .barra-voltar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:12px}
.rb .status-conexao{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:14px 16px;border-radius:15px;border:1px solid var(--line);background:var(--card);box-shadow:var(--sombra)}
.rb .status-conexao.sem{background:var(--warning-bg);border-color:#EAD3A2}
.rb .grade-unidades{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px}
.rb .cartao-unidade{border:1px solid var(--line);border-radius:15px;background:var(--card);box-shadow:var(--sombra);overflow:hidden}
.rb .cartao-unidade.conflito{border-color:var(--danger);background:var(--danger-bg)}
.rb .cartao-unidade-botao{display:flex;flex-direction:column;gap:6px;width:100%;text-align:left;padding:14px;border:none;background:none;font:inherit;color:inherit;cursor:pointer;min-height:100px}
.rb .cartao-unidade-botao:disabled{cursor:default}
.rb .cartao-unidade-botao:focus-visible{outline:2px solid var(--primary-3);outline-offset:-2px}
.rb .barra-progresso{height:10px;border-radius:999px;background:var(--line2);overflow:hidden;margin-top:10px}
.rb .barra-progresso span{display:block;height:100%;background:var(--primary-3);transition:width .4s}
.rb .offline .btn,.rb .offline .inp{min-height:46px}
.rb .offline .item-campo .btn{min-height:50px;min-width:84px;font-size:15px}
.rb .offline .foto-vazia{height:150px}
.rb .form-campo{min-width:0}
.rb .form-campo .tag{max-width:100%;white-space:normal;overflow-wrap:anywhere}
.rb .confrontantes-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
.rb .confrontantes-grid>div{min-width:0}
.rb .confrontantes-grid textarea{resize:vertical;min-height:80px}
@media (max-width:640px){
 .rb .form-campo .inp,.rb .confrontantes-grid textarea{font-size:16px}
 .rb .form-campo .barra-salvar>div{padding:10px 14px!important}
 .rb .form-campo .barra-salvar>div>span{width:100%;min-width:0}
 .rb .form-campo .barra-salvar .btn{white-space:normal}
}
/* UI-C12: no celular (também deitado) todo campo de digitação usa 16 px, para o iPhone não dar zoom ao tocar no campo; vence estilos menores das telas. */
@media (max-width:640px),(pointer:coarse) and (max-height:500px){.rb :is(input:not([type=checkbox],[type=radio],[type=range],[type=color],[type=file],[type=button],[type=submit]),select,textarea){font-size:16px!important}}

@media (max-width:640px){.rb .offline{padding:12px 10px 150px}.rb .offline .btn{font-size:15px}.rb .grade-unidades{grid-template-columns:1fr}.rb .offline .grade-fotos{grid-template-columns:1fr 1fr}.rb .offline .item-campo>div{flex:1 1 100%!important}}
.rb .pagina-home .layout-home>*,.rb .pagina-home .grade-painel>*{min-width:0}
.rb .layout-home{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:16px;margin-top:16px;align-items:start}
.rb .lista-pendencias{list-style:none;margin:0;padding:0}
.rb .lista-pendencias li+li{border-top:1px solid var(--line2)}
.rb .linha-link{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;width:100%;text-align:left;background:none;border:none;padding:10px 4px;font:inherit;color:inherit;cursor:pointer;border-radius:8px}
.rb .linha-link:hover:not(:disabled){background:var(--hover)}
.rb .linha-link:disabled{cursor:default}
.rb .quando{display:inline-flex;align-items:center;gap:4px;font-size:12.5px;white-space:nowrap;margin-top:3px}
.rb .grade-indicadores{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px}
.rb .indicador{display:flex;flex-direction:column;gap:2px;background:var(--card);border:1px solid var(--line);border-radius:14px;padding:12px 14px}
.rb .indicador-titulo{font-size:12.5px;font-weight:700;color:var(--muted)}
.rb .indicador-valor{font-size:28px;font-weight:800;color:var(--titulo);line-height:1.1}
.rb .indicador-delta{display:inline-flex;align-items:center;gap:4px;font-size:12px}
.rb .grafico-semanas{display:grid;grid-template-columns:repeat(8,1fr);gap:6px;height:130px;align-items:end}
.rb .coluna-semana{display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;gap:3px}
.rb .barra-semana{width:100%;max-width:38px;border-radius:6px 6px 2px 2px;min-height:3px;transition:height .4s}
.rb .valor-semana{font-size:11.5px;font-weight:700;color:var(--muted)}
.rb .rotulos-semana{display:grid;grid-template-columns:repeat(8,1fr);gap:6px;font-size:10.5px;color:var(--muted);text-align:center;margin-top:4px}
.rb .grade-painel{display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:14px;margin-top:14px}
.rb .barras-h{display:flex;flex-direction:column;gap:8px}
.rb .barra-h{display:grid;grid-template-columns:150px 1fr 34px;align-items:center;gap:10px;font-size:13.5px}
.rb .barra-h-rotulo{color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rb .barra-h-trilho{height:12px;border-radius:999px;background:var(--line2);overflow:hidden}
.rb .barra-h-trilho span{display:block;height:100%;border-radius:999px}
.rb .barra-h-valor{font-weight:700;text-align:right;color:var(--titulo)}
.rb .painel-campo{background:linear-gradient(135deg,#0D4D49,#147A74);border-radius:18px;padding:18px;color:#fff;box-shadow:0 14px 40px rgba(15,95,91,.25)}
.rb .icone-campo{width:64px;height:64px;border-radius:16px;background:var(--card);color:var(--primary);display:inline-flex;align-items:center;justify-content:center;flex:none}
.rb .btn-campo{background:var(--card);color:var(--primary);border:none;min-height:48px;font-size:15px}
.rb .lista-campo{margin-top:14px;background:var(--card);border-radius:14px;padding:4px 14px;color:var(--text)}
.rb .linha-campo{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:10px 0}
.rb .linha-campo+.linha-campo{border-top:1px solid var(--line2)}
.rb .acao-grande{position:relative}
.rb .contador-atalho{position:absolute;top:10px;right:12px;min-width:24px;height:24px;border-radius:999px;background:var(--warning);color:#fff;font-size:12px;font-weight:800;display:flex;align-items:center;justify-content:center;padding:0 6px}
.rb .pill-offline{display:inline-flex;align-items:center;gap:5px;background:var(--warning-bg);color:var(--warning);font-weight:700;font-size:13px;padding:5px 10px;border-radius:8px;border:none;cursor:pointer;font-family:inherit}
@media (max-width:1000px){.rb .layout-home{grid-template-columns:1fr}}
@media (max-width:640px){.rb .barra-h{grid-template-columns:110px 1fr 30px}.rb .grade-painel{grid-template-columns:1fr}.rb .indicador-valor{font-size:24px}}
.rb .lista-tipos{display:flex;flex-direction:column;gap:2px;border:1px solid var(--line);border-radius:12px;padding:6px}
.rb .item-tipo{display:flex;align-items:center;gap:8px;padding:4px 6px;border-radius:8px}
.rb .item-tipo:hover{background:var(--hover)}
.rb .item-tipo .btn-icone{width:30px;height:30px;color:var(--muted);border-color:transparent;background:transparent}
.rb .item-tipo .btn-icone:hover{color:var(--danger);border-color:#E7C3BF;background:var(--card)}
.rb .secao-ordenavel{position:relative;border-radius:15px;transition:opacity .12s}
.rb .secao-ordenavel.arrastando{opacity:.45}
.rb .secao-ordenavel.alvo-antes::before,.rb .secao-ordenavel.alvo-depois::after{content:"";position:absolute;left:10px;right:10px;height:4px;border-radius:4px;background:var(--primary-3);z-index:2}
.rb .secao-ordenavel.alvo-antes::before{top:-8px}
.rb .secao-ordenavel.alvo-depois::after{bottom:-8px}
.rb .alca{display:inline-flex;align-items:center;justify-content:center;width:26px;height:30px;border-radius:8px;color:var(--muted);cursor:grab}
.rb .alca:hover{background:var(--pill);color:var(--primary)}
.rb .secao-ordenavel.arrastando .alca{cursor:grabbing}
.rb .ordem-secao{min-width:24px;height:24px;border-radius:999px;background:var(--pill);color:var(--primary);font-size:12.5px;font-weight:800;display:inline-flex;align-items:center;justify-content:center;padding:0 6px}
.rb .login-pagina{min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px 16px;position:relative;overflow:hidden;background:#F4F8F7}
.rb .login-fundo{position:absolute;inset:0;pointer-events:none}
.rb .login-chuva{position:absolute;inset:0;width:100%;height:100%;cursor:crosshair;z-index:0}
.rb .login-dica{position:absolute;bottom:18px;left:0;right:0;text-align:center;font-size:12.5px;color:rgba(20,122,116,.7);z-index:1;pointer-events:none}
.rb .login-letra{position:absolute;writing-mode:vertical-rl;font-size:9px;font-weight:600;letter-spacing:.18em;color:rgba(20,122,116,.4);white-space:nowrap;animation-name:derivar;animation-timing-function:ease-in-out;animation-iteration-count:infinite;animation-direction:alternate}
@keyframes derivar{from{transform:translateY(-14px)}to{transform:translateY(14px)}}
.rb .login-cartao{position:relative;z-index:1;width:100%;max-width:360px;background:rgba(255,255,255,.94);border:1px solid rgba(20,122,116,.28);border-radius:24px;box-shadow:0 24px 70px rgba(15,95,91,.2);padding:24px 22px 26px}
.rb .login-titulo{margin:8px 0 18px;text-align:center;font-size:31px;font-weight:700;color:#0F625D;letter-spacing:-.01em}
.rb .login-rot{display:block;font-size:13px;font-weight:700;color:#6B7F7D;margin-bottom:5px}
.rb .login-inp{width:100%;height:40px;border:1px solid #D9E6E4;border-radius:10px;padding:8px 11px;font:inherit;font-size:15px;background:var(--card);color:#102A2A;margin-bottom:12px}
.rb .login-inp:focus{outline:none;border-color:#1A9A92;box-shadow:0 0 0 3px rgba(26,154,146,.12)}
.rb .login-botao{width:100%;height:38px;border:none;border-radius:8px;background:#0F625D;color:#fff;font:inherit;font-size:13px;font-weight:700;cursor:pointer;margin-top:4px}
.rb .login-botao:hover{background:#147A74}
.rb .login-botao:focus-visible{outline:2px solid #1A9A92;outline-offset:2px}
.rb .login-aviso{display:flex;gap:6px;align-items:flex-start;background:var(--warning-bg);color:var(--warning);font-size:13px;font-weight:600;border-radius:10px;padding:8px 10px;margin-bottom:12px}
.rb .login-rodape{position:relative;z-index:1;margin-top:16px;display:flex;flex-direction:column;align-items:center;gap:6px;font-size:12.5px;color:#6B7F7D;text-align:center}
.rb .login-perfis{display:flex;flex-direction:column;gap:6px;background:rgba(255,255,255,.94);border:1px solid var(--line);border-radius:12px;padding:10px}
.rb .soltar-docs{border:2px dashed var(--primary-3);border-radius:14px;background:var(--soft);color:var(--primary);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;padding:18px;cursor:pointer;text-align:center}
.rb .soltar-docs:hover,.rb .soltar-docs:focus-visible{background:#E2F1EE;outline:none;border-color:var(--primary)}
.rb .acoes-nucleo{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px;margin-bottom:16px}
.rb .acao-grande{display:flex;align-items:center;gap:12px;background:var(--card);border:1px solid var(--line);border-radius:15px;padding:14px 16px;text-align:left;cursor:pointer;font:inherit;color:inherit;box-shadow:var(--sombra)}
.rb .acao-grande:hover:not(:disabled){border-color:var(--primary-3)}
.rb .acao-grande:disabled{opacity:.5;cursor:not-allowed}
.rb .acao-grande strong{display:block;color:var(--titulo);font-size:15.5px}
.rb .acao-grande span span{display:block;font-size:13px;color:var(--muted)}
.rb .acao-icone{width:46px;height:46px;border-radius:12px;background:var(--primary);color:#fff;display:inline-flex;align-items:center;justify-content:center;flex:none}
.rb .contador{position:absolute;top:-5px;right:-5px;min-width:19px;height:19px;border-radius:999px;background:var(--danger);color:#fff;font-size:11px;font-weight:800;display:flex;align-items:center;justify-content:center;padding:0 4px;border:2px solid #fff}
.rb .painel-notif{position:absolute;right:0;top:48px;width:min(380px,92vw);z-index:85;padding:0;overflow:hidden}
.rb .item-notif{display:flex;flex-direction:column;gap:2px;width:100%;text-align:left;border:none;border-bottom:1px solid var(--line2);padding:11px 14px;cursor:pointer;font:inherit}
.rb .item-notif:hover{background:var(--hover)!important}
.rb .ponto{width:8px;height:8px;border-radius:999px;background:var(--primary-3);display:inline-block;flex:none}
.rb .layout-campo{display:grid;grid-template-columns:260px minmax(0,1fr);gap:16px;align-items:start}
.rb .lista-unidades{padding:6px;position:sticky;top:82px;max-height:calc(100vh - 110px);overflow-y:auto}
.rb .unidade{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;border:none;background:none;padding:9px 10px;border-radius:10px;cursor:pointer;font:inherit;font-size:14px;text-align:left;color:var(--text)}
.rb .unidade:hover{background:var(--hover)}
.rb .unidade.ativa{background:var(--soft);box-shadow:inset 3px 0 0 var(--primary)}
.rb .grade-fotos{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:14px}
.rb .foto-vazia{width:100%;height:170px;border:2px dashed var(--primary-3);border-radius:12px;background:var(--soft);color:var(--primary);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;font:inherit;font-weight:650;cursor:pointer;padding:10px;text-align:center}
.rb .foto-vazia:disabled{opacity:.5;cursor:not-allowed}
.rb .item-campo{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:12px 0;border-top:1px solid var(--line2)}
.rb .item-campo .btn{min-height:44px}
.rb .layout-prf{display:grid;grid-template-columns:minmax(280px,380px) minmax(0,1fr);gap:16px;align-items:start}
@media (max-width:1100px){.rb .layout-prf{grid-template-columns:1fr}}
@media (max-width:800px){.rb .layout-campo{grid-template-columns:1fr}.rb .lista-unidades{display:none}}

@media (max-width:1100px){.rb .layout-proc{grid-template-columns:minmax(0,1fr)}.rb .lateral{position:static}}
@media (max-width:900px){.rb .app{grid-template-columns:minmax(0,1fr)}.rb .nav{position:fixed;left:0;top:0;bottom:0;width:265px;z-index:70;transform:translateX(-100%);transition:transform .2s}.rb .nav.aberta{transform:none}.rb .btn-menu{display:inline-flex}.rb .barra-salvar{left:0}.rb .toast{left:50%}
 .rb .trilha{grid-template-columns:1fr 1fr;gap:16px 8px}.rb .trilha .eixo,.rb .trilha .eixo-feito{display:none}}
@media (max-width:640px){.rb .fg{grid-template-columns:1fr!important}.rb .fg>div{grid-column:auto!important}.rb .contem{padding:16px 14px 110px}.rb .topo{padding:12px 14px}
 .rb .trilha{grid-template-columns:1fr}.rb .estaca{flex-direction:row;gap:14px;text-align:left}.rb .estaca .nome{margin-top:0}}
/* Abas internas (03/12/2026): abas-internas.js e AbasInternas.jsx */
.rb .abas-internas{display:flex;align-items:flex-end;gap:8px;padding:8px 26px 0;background:var(--soft);border-bottom:1px solid var(--line);min-width:0}
.rb .abas-internas-lista{display:flex;align-items:flex-end;gap:4px;min-width:0;flex:0 1 auto;overflow-x:auto;scrollbar-width:thin}
.rb .aba-interna{display:flex;align-items:center;flex:0 1 auto;width:220px;min-width:110px;border:1px solid var(--line);border-bottom:none;border-radius:10px 10px 0 0;background:transparent;color:var(--muted)}
.rb .aba-interna.ativa{background:var(--card);color:var(--titulo);margin-bottom:-1px;padding-bottom:1px}
.rb .aba-interna>button[role=tab]{display:flex;align-items:center;gap:6px;flex:1;min-width:0;min-height:36px;padding:6px 6px 6px 12px;border:none;background:transparent;color:inherit;font:inherit;font-size:14px;font-weight:600;cursor:pointer;text-align:left}
.rb .aba-interna-nome{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.rb .aba-interna-rascunho{color:var(--warning);font-size:20px;line-height:1}
.rb .aba-interna-fechar{display:flex;align-items:center;justify-content:center;width:28px;height:28px;margin-right:4px;border:none;border-radius:8px;background:transparent;color:inherit;cursor:pointer;flex-shrink:0}
.rb .aba-interna-fechar:hover,.rb .aba-interna>button[role=tab]:hover{color:var(--primary)}
.rb .aba-interna-fechar:hover{background:var(--pill)}
.rb .aba-interna-nova{display:flex;align-items:center;gap:4px;flex-shrink:0;min-height:32px;margin-bottom:4px;padding:4px 10px;border:1px dashed var(--line2);border-radius:8px;background:transparent;color:var(--primary);font:inherit;font-size:14px;font-weight:600;cursor:pointer}
.rb .aba-interna-nova:disabled{opacity:.5;cursor:not-allowed}
@media(max-width:640px){.rb .abas-internas{padding:6px 12px 0}.rb .aba-interna{width:160px;min-width:96px}}
@media (prefers-reduced-motion: reduce){.rb *{transition:none!important;animation:none!important}}
`;

export { CSS };
