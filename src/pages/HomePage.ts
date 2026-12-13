import logoIcon from "../assets/pricepocket_logo_icon.png";

export type HomeDestination = "schedule" | "planner" | "team" | "settings";
interface HomePageOptions {
    readonly businessName: string;
    readonly onNavigate: (destination: HomeDestination) => void;
}
function escapeHtml(value: string): string {
    return value.replace(/[&<>'"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"})[c] ?? c);
}
const scenes = [
    { label: "Know your team", title: "Team", caption: "Keep employee information, availability and contractual hours organized." },
    { label: "Make every hour count", title: "Planner", caption: "Build schedules around your people and business requirements." },
    { label: "See the whole week", title: "Planner", caption: "Review contractual fulfillment, operating hours coverage and workforce allocation." },
    { label: "Keep everyone informed", title: "Schedule", caption: "Give your team a clear view of upcoming shifts." },
] as const;
const people = ["Emma Wilson", "Daniel Miller", "Sophie Taylor", "Alex Brown"];
const shifts = [["10:30–17:30","10:30–17:30","—","10:30–17:30","10:30–17:30","10:30–17:30"],["15:30–20:30","15:30–20:30","15:30–20:30","—","15:30–20:30","—"],["—","—","10:30–15:30","15:30–20:30","—","15:30–20:30"],["—","—","—","—","—","12:30–17:30"]];
function sceneMarkup(index: number): string {
    const schedule = `<div class="crew-demo-table"><table><thead><tr><th>Employee</th>${["Mon","Tue","Wed","Thu","Fri","Sat"].map(d=>`<th>${d}</th>`).join("")}</tr></thead><tbody>${people.map((name,i)=>`<tr><th>${name}</th>${shifts[i].map(s=>`<td><span class="${s === "—" ? "" : "crew-demo-shift"}">${s}</span></td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
    const content = [
        `<div class="crew-demo-team">${people.map((name,i)=>`<div><span class="crew-demo-avatar">${name.split(" ").map(n=>n[0]).join("")}</span><span><b>${name}</b><small>Active employee</small></span><strong>${[35,20,15,5][i]} h / week</strong></div>`).join("")}</div>`,
        schedule,
        `<div class="crew-demo-metrics">${[["Contractual fulfillment","100%"],["Operating hours covered","100%"],["Scheduled hours","75:00"]].map(([l,v])=>`<div><small>${l}</small><strong>${v}</strong></div>`).join("")}</div><h3>Daily staffing profile</h3><div class="crew-demo-profiles">${["Mon","Tue","Wed","Thu","Fri","Sat"].map((d,i)=>`<div><small>${d}</small><div class="crew-demo-bars">${Array.from({length:20},(_,j)=>{const minute=630+j*30;const count=shifts.filter(row=>{const s=row[i];if(s==="—")return false;const [a,b]=s.split("–").map(t=>{const [h,m]=t.split(":").map(Number);return h*60+m;});return minute>=a&&minute<b;}).length;return `<i style="height:${count*30}%" title="${count} scheduled employees"></i>`;}).join("")}</div></div>`).join("")}</div>`,
        schedule
    ][index];
    return `<div class="home-story-scene"><div class="home-story-sidebar" aria-hidden="true"><strong>PricePocket Crew</strong>${["Home","Schedule","Planner","Team","Settings"].map(n=>`<span class="${n===scenes[index].title?"active":""}">${n}</span>`).join("")}</div><div class="home-story-content"><div class="home-story-toolbar"><span><small>WORKSPACE PREVIEW</small>${index===2?"Weekly overview":scenes[index].title}</span><b>Example data</b></div>${content}</div></div>`;
}
function featureCard(title: string, description: string): string {
    return `<article class="home-feature-card"><div class="home-feature-copy"><h3>${title}</h3><p>${description}</p></div></article>`;
}
export function homePageMarkup(businessName: string): string {
    return `<section class="home-page crew-home">
    <nav class="home-nav" aria-label="Homepage navigation">
    <a class="home-wordmark" href="#home-hero">
        <img src="${logoIcon}" alt="">
        PricePocket <span class="home-product-name">Crew</span>
    </a>

        <div class="home-nav-links">
            <a href="#app-preview">Workspace</a>
            <a href="#features">Essentials</a>
            <a href="#principles">Design</a>
            <a href="#contact">Get started</a>
        </div>
    </nav>
        <section class="home-hero" id="home-hero"><h1>Serious staffing.<br><span>Surprisingly simple.</span></h1><p class="home-hero-copy">Plan your workforce, manage contractual hours, and keep your team organized—without losing sight of the people behind your business.</p><div class="home-hero-actions"><button type="button" class="home-button primary" data-home-destination="planner">Open Planner</button><button type="button" class="home-button secondary" data-home-destination="schedule">View Schedule</button></div></section>
        <div class="home-audience-quote"><span aria-hidden="true"></span><p><small>Built for</small>Independent retailers.<br>Neighborhood cafés.<br>Small businesses.<br>People managing people.</p><span aria-hidden="true"></span></div>
        <section class="home-preview-section" id="app-preview"><div class="home-section-heading"><p class="home-eyebrow">One focused workspace</p><h2>From people to planning.</h2><p class="home-section-copy">Bring your team, business requirements, and schedules together in one clear workspace.</p></div><div class="home-storyboard"><div class="home-storyboard-steps" role="tablist" aria-label="Crew workspace preview">${scenes.map((s,i)=>`<button id="crew-story-${i}" type="button" role="tab" aria-selected="${i===0}" aria-controls="home-storyboard-panel" tabindex="${i===0?0:-1}" data-crew-scene="${i}"><strong>0${i+1}</strong><span>${s.label}</span></button>`).join("")}</div><div class="home-storyboard-stage"><div class="home-preview-windowbar" aria-hidden="true"><span></span><span></span><span></span><div>PricePocket Crew</div></div><div id="home-storyboard-panel" class="home-storyboard-panel" role="tabpanel" tabindex="0" aria-labelledby="crew-story-0">${sceneMarkup(0)}</div></div><div class="home-storyboard-caption"><span id="home-storyboard-position">01 / 04</span><p id="home-storyboard-copy">${scenes[0].caption}</p><button class="crew-play" type="button" data-crew-play>Play preview</button></div></div></section>
        <section class="home-features" id="features"><div class="home-section-heading"><p class="home-eyebrow">The essentials</p><h2>Everything you need. Nothing you don't.</h2></div><div class="home-feature-grid">${featureCard("Schedule","Keep your team informed with clear, accessible schedules.")}${featureCard("Planner","Create and review shifts around contractual hours, availability and business needs.")}${featureCard("Team","Manage employees, availability, vacation and sickness in one place.")}${featureCard("Business calendar","Plan around public holidays, exceptional closures and changes to operating hours.")}${featureCard("Settings","Define scheduling boundaries, operating hours and break policies.")}</div></section>
        <section class="home-principles" id="principles"><div class="home-principles-heading"><p class="home-eyebrow">Designed around what matters</p><h2>Simple on the surface.<br>Serious underneath.</h2><p>Choose a principle to see how it shapes the product.</p></div><div class="home-principles-explorer"><div class="home-principle-tabs" role="tablist" aria-label="PricePocket principles">${principleTab("goals","Simple, but powerful",true)}${principleTab("foundation","Ready to adapt")}${principleTab("data","Complete and yours")}</div><div id="home-principle-panel" class="home-principle-panel" role="tabpanel" tabindex="0" aria-labelledby="home-principle-goals">${principleContent.goals}</div></div></section>
        <section class="home-final-cta" id="contact"><div class="home-cta-glow" aria-hidden="true"></div><p class="home-eyebrow">Built for the next shift</p><h2>Focus on your people.<br>Not the paperwork.</h2><p>Workforce planning that stays simple, useful, and yours.</p><button type="button" class="home-button primary" data-home-destination="planner">Open Planner →</button></section><footer class="home-footer"><strong>PricePocket Crew</strong><span>${escapeHtml(businessName)}</span><span>Your business. Your data. Your way.</span></footer></section>`;
}
export function renderHomePage(container: HTMLElement, options: HomePageOptions): void {
    container.innerHTML = homePageMarkup(options.businessName);
    container.querySelectorAll<HTMLButtonElement>("[data-home-destination]").forEach(button=>button.addEventListener("click",()=>{const destination=button.dataset.homeDestination as HomeDestination; options.onNavigate(destination);}));
    setupPrincipleExplorer(container);
    const tabs=Array.from(container.querySelectorAll<HTMLButtonElement>("[data-crew-scene]"));
    const panel=container.querySelector<HTMLElement>("#home-storyboard-panel");
    const position=container.querySelector<HTMLElement>("#home-storyboard-position");
    const copy=container.querySelector<HTMLElement>("#home-storyboard-copy");
    const play=container.querySelector<HTMLButtonElement>("[data-crew-play]");
    if(!panel||!position||!copy||!play)return;
    let index=0; let timer:number|undefined;
    const stop=()=>{window.clearInterval(timer);timer=undefined;play.textContent="Play preview";};
    const select=(i:number)=>{index=i;tabs.forEach((t,j)=>{t.setAttribute("aria-selected",String(i===j));t.tabIndex=i===j?0:-1;});panel.innerHTML=sceneMarkup(i);panel.setAttribute("aria-labelledby",tabs[i].id);position.textContent=`0${i+1} / 04`;copy.textContent=scenes[i].caption;};
    tabs.forEach((tab,i)=>{tab.addEventListener("click",()=>{stop();select(i);});tab.addEventListener("keydown",e=>{if(!["ArrowLeft","ArrowRight","Home","End"].includes(e.key))return;e.preventDefault();stop();const next=e.key==="Home"?0:e.key==="End"?tabs.length-1:(i+(e.key==="ArrowRight"?1:-1)+tabs.length)%tabs.length;select(next);tabs[next].focus();});});
    play.addEventListener("click",()=>{if(timer!==undefined){stop();return;}play.textContent="Pause preview";timer=window.setInterval(()=>{if(!panel.isConnected){stop();return;}select((index+1)%tabs.length);},4600);});
    panel.addEventListener("focusin",stop);
}

const principleContent = {
    goals: `
        <h3>Simple to start. Powerful when you need it.</h3>
        <p>
            PricePocket puts the right tools where the work happens, so you can
            get started without learning the whole system first. From day one,
            you can focus on the work you need to get done.
        </p>
        <div class="home-principle-signals">
            <span>Clear from day one</span>
            <span>Capability on demand</span>
        </div>
    `,
    data: `
        <h3>Your business history should never become leverage.</h3>
        <p>
            Your business records belong to you. Crew is designed around clear records, privacy, and data portability.
        </p>
        <div class="home-principle-signals">
            <span>Portable by design</span>
            <span>Privacy respected</span>
        </div>
    `,
    foundation: `
        <h3>Small, focused parts can support serious work.</h3>
        <p>
            PricePocket is designed to grow while staying flexible, focused,
            and easy to use. Strong boundaries keep the product adaptable while
            dependable workflows protect critical business records.
        </p>
        <div class="home-principle-signals">
            <span>Built to evolve</span>
            <span>Dependable workflows</span>
        </div>
    `,
} as const;

type PrincipleId = keyof typeof principleContent;

function principleTab(
    id: PrincipleId,
    label: string,
    selected = false,
): string {
    return `
        <button
            id="home-principle-${id}"
            type="button"
            role="tab"
            aria-selected="${selected}"
            aria-controls="home-principle-panel"
            tabindex="${selected ? "0" : "-1"}"
            data-principle="${id}"
        >
            <span aria-hidden="true">${selected ? "●" : "○"}</span>
            ${label}
        </button>
    `;
}

function setupPrincipleExplorer(root: HTMLElement): void {
    const tabs = Array.from(
        root.querySelectorAll<HTMLButtonElement>("[data-principle]"),
    );
    const panel = root.querySelector<HTMLElement>("#home-principle-panel");

    if (!panel || tabs.length === 0) return;

    const select = (tab: HTMLButtonElement): void => {
        const id = tab.dataset.principle as PrincipleId | undefined;
        if (!id || !principleContent[id]) return;

        tabs.forEach(candidate => {
            const selected = candidate === tab;
            candidate.setAttribute("aria-selected", String(selected));
            candidate.tabIndex = selected ? 0 : -1;
            const marker = candidate.querySelector("span");
            if (marker) marker.textContent = selected ? "●" : "○";
        });
        panel.innerHTML = principleContent[id];
        panel.setAttribute("aria-labelledby", tab.id);
    };

    tabs.forEach((tab, index) => {
        tab.addEventListener("click", () => select(tab));
        tab.addEventListener("keydown", event => {
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
                return;
            }
            event.preventDefault();
            const direction = event.key === "ArrowRight" ? 1 : -1;
            const next = tabs[(index + direction + tabs.length) % tabs.length];
            next?.focus();
            if (next) select(next);
        });
    });
}
