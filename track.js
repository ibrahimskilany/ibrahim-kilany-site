/* Visitor counts for the plain pages (no cookies, no personal data; real site only).
   Same counters as index.html; results are on stats.html. */
(()=>{
if(location.hostname!=="ibrahimskilany.github.io"||navigator.webdriver||localStorage.getItem("ik-notrack"))return;
const A="https://abacus.jasoncameron.dev/hit/ibrahimkilany-site/",k=s=>String(s).toLowerCase().replace(/[^a-z0-9_-]+/g,"-").slice(0,60);
const hit=key=>{try{fetch(A+k(key),{mode:"no-cors",keepalive:true,cache:"no-store"})}catch(e){}};
if(!sessionStorage.getItem("ik-v")){sessionStorage.setItem("ik-v","1");
 hit("visits");hit("day-"+new Date().toLocaleDateString("en-CA",{timeZone:"Africa/Cairo"}));
 let r="";try{r=document.referrer?new URL(document.referrer).hostname:""}catch(e){}
 const src=!r||r===location.hostname?"direct":/instagram/.test(r)?"instagram":/linkedin|lnkd/.test(r)?"linkedin":/behance/.test(r)?"behance":/google/.test(r)?"google":/facebook|fb\./.test(r)?"facebook":/(^|\.)t\.co$|twitter|x\.com/.test(r)?"x":/whatsapp/.test(r)?"whatsapp":/is\.gd/.test(r)?"shortlink":"other";
 hit("ref-"+src);hit(matchMedia("(pointer:coarse)").matches?"dev-phone":"dev-desktop");
 if(!localStorage.getItem("ik-seen")){localStorage.setItem("ik-seen","1");hit("new-visitors")}}
const [a,b,c]=location.pathname.replace(/^\/[^/]+\//,"").replace(/index\.html$/,"").split("/");
const key=a==="journal"?(b?"art-"+b:"page-journal"):a==="ar"?(c?"art-ar-"+c:"page-journal-ar"):a==="work"?(b?"proj-"+b:"page-work"):a==="plugins"?"page-plugins":"page-resume";
if(!sessionStorage.getItem("ik-p-"+key)){sessionStorage.setItem("ik-p-"+key,"1");hit(key)}
document.addEventListener("click",e=>{const l=e.target.closest("a[href]");if(!l)return;const u=l.getAttribute("href")||"";
 const m=/assets\/plugins\/([A-Za-z0-9-]+)\.(ccx|zip|pdf)/.exec(u);
 if(m){hit("dl-"+m[1]);if(m[2]!=="pdf")hit("downloads")}
 else if(/^mailto:/.test(u))hit(/Hiring/.test(decodeURIComponent(u))?"click-hire":"click-email");
 else if(/resume\.(pdf|html)/.test(u))hit("click-resume")},true);
})();
