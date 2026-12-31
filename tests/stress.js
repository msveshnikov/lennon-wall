// Нагрузка: 12 ботов, мазки по всей стене, бан, отмена, kill -9 посреди отката. node tests/stress.js <пустая папка> <мазков на бота>
const {spawn,execFileSync}=require('child_process'),fs=require('fs'),path=require('path').join(__dirname,'../');const {Bot}=require(path+'tests/bot.js'),{Plans,Store}=require(path+'server/store.js');
const dir=process.argv[2],N=+process.argv[3],PORT=8194,wait=ms=>new Promise(r=>setTimeout(r,ms));fs.rmSync(dir,{recursive:true,force:true});fs.mkdirSync(dir,{recursive:true});fs.symlinkSync(path+'build/zero',dir+'/zero');
(async()=>{const pw=execFileSync('node',[path+'tools/password.js',dir]).toString().trim();let srv;
const up=()=>new Promise(ok=>{srv=spawn('node',['--no-warnings',path+'server/server.js'],{env:{...process.env,PORT,DATA:dir},stdio:['ignore','pipe','inherit']});srv.stdout.on('data',d=>{for(const l of String(d).split('\n')){if(/start|tiles|error/.test(l))console.log(l);if(/"start"/.test(l))ok()}})});
await up();const U=`http://127.0.0.1:${PORT}/wall/admin`;let r=await fetch(U+'/login',{method:'POST',headers:{'x-wall-admin':'1'},body:JSON.stringify({password:pw})});const jar=r.headers.get('set-cookie').split(';')[0];
const crew=Array.from({length:12},()=>new Bot(PORT));await Promise.all(crew.map(b=>b.ready));const R=(a,b)=>a+Math.random()*(b-a);
const t0=Date.now();
await Promise.all(crew.map(async(b,q)=>{for(let i=0;i<N;i++){let x=R(200,10000),y=R(200,2300),a=R(0,6);const l=b.begin({tool:[0,1,2][i%3],paint:[0,1,3][i%3],rgb:0xffffff*Math.random()|0,radius:R(i%3==2?24:120,i%3==2?120:480)|0,seed:i+1});const n=8;for(let c=0;c<n;c++){const p=[];for(let k=0;k<6;k++){p.push(x*8|0,y*8|0);a+=R(-.4,.4);x+=Math.cos(a)*12;y+=Math.sin(a)*12}b.chunk(l,c,p);await wait(16)}b.end(l,n)}}));
while(crew.some(b=>b.acks<N*9)&&!crew.some(b=>b.closed))await wait(500);
console.log('нарисовано за',(Date.now()-t0)/1000,'с, мазков',N*12);
const probe=crew[1],s=new Store(dir+'/wall.db',1);
const caught=async(ms=400000)=>{const t=Date.now();for(;;){await wait(100);let ok=true;for(const id of s.db.prepare('select tile,max(seq) m from tile_chunks group by tile').all()){const n=id.tile%2**24;if(probe.tiles.get(`${n>>16}/${n&255}_${(n>>8)&255}`).a<id.m){ok=false;break}}if(ok||Date.now()-t>ms)return (Date.now()-t)/1000}};
console.log('догнал за',await caught());await wait(1000);
const {replay}=require(path+'tests/replay.js');
console.log('tile_chunks',s.db.prepare('select count(*) n from tile_chunks').get().n,'снимков',s.db.prepare('select count(*) n from checkpoints').get().n);
const act=async(b)=>{const t=Date.now();let j=await(await fetch(U+'/act',{method:'POST',headers:{'x-wall-admin':'1',cookie:jar},body:JSON.stringify(b)})).json();return [JSON.stringify(j),Date.now()-t]};
const A=async p=>{const t=Date.now(),d=await(await fetch(U+p,{headers:{cookie:jar}})).text();console.log(p,Date.now()-t,'мс',d.length/1000|0,'КБ')};
await A('/author?id=1');await A('/under?x=5000&y=1200');
let r2=await act({kind:'ban',user:1});console.log('бан',r2,'стена за',await caught(),'RSS',execFileSync('ps',['-o','rss=','-p',srv.pid]).toString().trim()/1000|0,'МБ');
// возврат, пока другой рисует
const go=(async()=>{for(let i=0;i<40;i++){const l=probe.begin({tool:0,paint:0,rgb:255,radius:160,seed:i+1}),t=Date.now(),n=probe.acks;probe.chunk(l,0,[40000+i*400,9000,40400+i*400,9400]);probe.end(l,1);while(probe.acks<n+2)await wait(2);probe.lag.push(Date.now()-t);await wait(40)}})();
r2=await act({kind:'undo',action:1});await go;console.log('возврат',r2,'стена за',await caught(),'подтверждение мазка, худшее',Math.max(...probe.lag),'мс');
await wait(1500);let R1=replay(dir,probe.tiles);console.log('сверка',JSON.stringify(R1));
r2=await act({kind:'ban',user:2});await wait(700);srv.kill('SIGKILL');console.log('kill -9 посреди отката');await wait(500);await up();const last=new Bot(PORT);await last.ready;await wait(9000);R1=replay(dir,last.tiles);console.log('после сбоя',JSON.stringify(R1));
srv.kill();process.exit()})()
