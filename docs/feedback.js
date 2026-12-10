const REVISION='v03-2026-12-09-client-revisions';
const safeStorage={get(k){try{return localStorage.getItem(k)||''}catch{return ''}},set(k,v){try{localStorage.setItem(k,v)}catch{}}};
let backend;
const feedbackPanels=[];
const overview=node('div','feedback-overview');overview.setAttribute('role','status');document.querySelector('main').prepend(overview);
function updateOverview(){const count=feedbackPanels.reduce((n,p)=>n+p.newCount,0);overview.textContent=count?`${count} new comment${count===1?'':'s'} to review`:'No new comments';overview.classList.toggle('has-new',count>0);}

async function connect(){
 if(!backend)backend=(async()=>{
  const [app,auth,store,config]=await Promise.all([import('https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js'),import('https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js'),import('https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js'),fetch('feedback-config.json').then(r=>{if(!r.ok)throw Error('Configuration unavailable');return r.json()})]);
  const instance=app.initializeApp(config,'creative-feedback');return {auth:auth.getAuth(instance),authApi:auth,db:store.getFirestore(instance),store};
 })().catch(e=>{backend=null;throw e});
 return backend;
}
function node(tag,cls,text){const el=document.createElement(tag);if(cls)el.className=cls;if(text)el.textContent=text;return el;}
function readSeen(piece){try{const values=JSON.parse(safeStorage.get('seen-comments-'+piece)||'[]');return new Set(Array.isArray(values)?values:[]);}catch{return new Set();}}
function attach(container,piece){
 const panel=node('details','piece-feedback');const summary=node('summary','','Feedback · '+piece);const badge=node('span','feedback-new');summary.append(badge);panel.append(summary);const state={newCount:0};feedbackPanels.push(state);let seen=readSeen(piece),latest=[];
 const body=node('div','feedback-body');const hint=node('p','feedback-help','Leave guidance for this piece. Your name and comments will be visible to anyone with the review link.');body.append(hint);
 const form=node('form');const nl=node('label','','Your name');const name=node('input');name.name='name';name.required=true;name.maxLength=80;name.autocomplete='name';name.value=safeStorage.get('reviewer-name');nl.append(name);
 const ml=node('label','','Comment or requested change');const message=node('textarea');message.name='message';message.required=true;message.maxLength=3000;message.rows=4;message.placeholder=piece.endsWith('video')?'Include the time in the video, if relevant.':'Describe the adjustment you would like.';message.value=safeStorage.get('draft-'+piece);ml.append(message);
 const trap=node('input','feedback-honeypot');trap.name='website';trap.tabIndex=-1;trap.autocomplete='off';trap.setAttribute('aria-hidden','true');
 const submit=node('button','feedback-submit','Send comment');submit.type='submit';const status=node('p','feedback-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');form.append(nl,ml,trap,submit,status);body.append(form);
 const markRead=node('button','feedback-retry','Mark comments as seen');markRead.type='button';body.append(markRead);markRead.addEventListener('click',()=>{latest.forEach(doc=>seen.add(doc.id));safeStorage.set('seen-comments-'+piece,JSON.stringify([...seen]));render(latest);});
 const history=node('div','feedback-history');history.setAttribute('aria-label','Saved comments for '+piece);body.append(history);panel.append(body);container.append(panel);
 message.addEventListener('input',()=>safeStorage.set('draft-'+piece,message.value));name.addEventListener('input',()=>safeStorage.set('reviewer-name',name.value));
 let busy=false;
 function render(docs){
  latest=docs;history.replaceChildren();state.newCount=docs.filter(doc=>!doc.data().resolved&&!seen.has(doc.id)).length;badge.textContent=state.newCount?'New · '+state.newCount:'';badge.hidden=!state.newCount;markRead.hidden=!state.newCount;updateOverview();
  if(!docs.length)history.append(node('p','feedback-help','No comments yet.'));
  for(const doc of docs){const item=doc.data(),article=node('article','feedback-comment');article.classList.toggle('is-resolved',item.resolved===true);article.append(node('strong','',item.name));const when=item.createdAt?.toDate();if(when)article.append(node('time','',when.toLocaleString([], {dateStyle:'medium',timeStyle:'short'})));if(!item.resolved&&!seen.has(doc.id))article.append(node('span','feedback-new','New'));article.append(node('p','',item.message));
   const label=node('label','feedback-resolve'),check=node('input');check.type='checkbox';check.checked=item.resolved===true;check.setAttribute('aria-label','Resolved: '+item.message.slice(0,100));label.append(check,document.createTextNode('Resolved'));article.append(label);const saved=node('span','feedback-status');saved.setAttribute('role','status');article.append(saved);
   check.addEventListener('change',async()=>{const intended=check.checked;check.disabled=true;saved.textContent='Saving…';try{const b=await connect();await b.auth.authStateReady();const user=b.auth.currentUser||(await b.authApi.signInAnonymously(b.auth)).user;await b.store.updateDoc(doc.ref,{resolved:intended,resolvedAt:b.store.serverTimestamp(),resolvedBy:user.uid});seen.add(doc.id);safeStorage.set('seen-comments-'+piece,JSON.stringify([...seen]));saved.textContent='Saved';}catch{check.checked=!intended;saved.textContent='Could not save. Please try again.';}finally{check.disabled=false;}});history.append(article);
  }
 }
 let unsubscribe,loading=false;
 async function load(){
  if(loading)return;loading=true;if(unsubscribe)unsubscribe();
  try{const b=await connect(),s=b.store;unsubscribe=s.onSnapshot(s.query(s.collection(b.db,'pieces',piece,'comments'),s.orderBy('createdAt','desc'),s.limit(100)),snap=>render(snap.docs),()=>showError());}catch{showError();}finally{loading=false;}
 }
 function showError(){history.replaceChildren(node('p','feedback-help','Comments could not be loaded.'));const retry=node('button','feedback-retry','Try again');retry.type='button';retry.addEventListener('click',load);history.append(retry);badge.textContent='Unavailable';badge.hidden=false;}
 load();
 form.addEventListener('submit',async e=>{e.preventDefault();if(busy||trap.value)return;const n=name.value.trim(),m=message.value.trim();if(!n||!m){status.textContent='Please enter your name and a comment.';return;}busy=true;submit.disabled=true;status.textContent='Saving comment…';
  try{const b=await connect();await b.auth.authStateReady();const user=b.auth.currentUser||(await b.authApi.signInAnonymously(b.auth)).user;const s=b.store,batch=s.writeBatch(b.db);batch.set(s.doc(s.collection(b.db,'pieces',piece,'comments')),{name:n,message:m,uid:user.uid,createdAt:s.serverTimestamp(),revision:REVISION});batch.set(s.doc(b.db,'reviewers',user.uid),{lastPost:s.serverTimestamp()});await batch.commit();message.value='';safeStorage.set('draft-'+piece,'');safeStorage.set('reviewer-name',n);status.textContent='Comment saved. Thank you!';await load();
  }catch(error){status.textContent=error.code==='permission-denied'?'Please wait 10 seconds before posting again, then retry. Your comment is still here.':'Could not save your comment. Please check your connection and try again. Your text is still here.';}
  finally{busy=false;submit.disabled=false;}
 });
}
document.querySelectorAll('figure').forEach(fig=>{const button=fig.querySelector('[data-image]');const match=button?.dataset.image?.match(/(NS\d{5}-\d{2})\.png/);if(match)attach(fig,match[1]);});
document.querySelectorAll('.video-layout').forEach(video=>{const target=node('div','video-feedback');video.after(target);attach(target,video.dataset.feedbackId||'NS14311-video');});
