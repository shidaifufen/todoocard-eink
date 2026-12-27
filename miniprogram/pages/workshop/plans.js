import { stamp, clock, duePlans } from '../../lib/store.js';
import { withDeadline } from '../../lib/boards.js';
import { randomItems } from '../../shared/sources.js';
import { preferredFor } from '../../shared/providers.js';
import { refreshContent } from '../../lib/content.js';
import { call, message } from '../../shared/miniplatform.js';
import { friendlyFailure } from './device.js';

const pickedKinds = selection => Object.fromEntries(selection.map(id => [id, true]));
export const freshPlan = () => ({id:'',enabled:true,start:clock(new Date()),end:'22:00',interval:0,days:'all',kinds:['summary']});

const days = {all:'每天', workday:'工作日', weekend:'周末'};
export function planRows(plans, name) {
  return plans.slice().sort((a,b) => a.start.localeCompare(b.start)).map(plan => ({
    ...plan,
    names: plan.kinds.map(name).join('、'),
    repeat: plan.interval ? (days[plan.days] || days.all) + ' · 每 ' + plan.interval + ' 分钟，至 ' + plan.end : days.all,
  }));
}

export function historyRows(history) {
  return history.map(item => {
    const pending = !item.confirmed && (item.outcome === 'uncertain' || /数据已写入.*显影超时/.test(item.detail));
    const detail = friendlyFailure(item.detail || '暂无详细信息');
    return {
      ...item, detail,
      outcome: item.confirmed ? 'sent' : pending ? 'uncertain' : 'failed',
      outcomeText: item.confirmed ? '已显影' : pending ? '待确认' : '失败',
    };
  });
}

export const planActions = {
  showHistory({currentTarget:{dataset:{id}}}) {
    const item = this.data.history.find(entry => entry.id === id);
    if (item) this.setData({historyItem:item});
  },
  closeHistory() { this.setData({historyItem:null}); },
  resend() {
    const item=this.data.historyItem;
    if (!item?.path || this.data.busy || this.data.scanning) return;
    this.closeHistory();
    if (!this.state.device || this.data.link.error) return this.openDevice();
    return this.sendKind(item.kind,{replay:item.path,source:item.source});
  },

  togglePlan({currentTarget:{dataset:{id}},detail}) {
    this.commit({plans:this.state.plans.map(plan => plan.id === id ? {...plan, enabled:detail.value} : plan)});
  },
  addPlan() {
    const plan=freshPlan();
    if (this.data.planCards.some(c => c.id === this.data.kind)) plan.kinds=[this.data.kind];
    this.setData({planEditor:true,isInterval:!!plan.interval,plan:{...plan,kindsMap:pickedKinds(plan.kinds)}});
  },
  editPlan({currentTarget:{dataset:{id}}}) {
    const plan=this.state.plans.find(item=>item.id===id);
    this.setData({planEditor:true,isInterval:!!plan.interval,plan:{...plan,kindsMap:pickedKinds(plan.kinds)}});
  },
  planInput({detail,currentTarget:{dataset:{key}}}) {
    this.setData({['plan.'+key]:key==='interval' ? Number(detail.value) : detail.value});
  },
  planDay({currentTarget:{dataset:{id}}}) { this.setData({'plan.days':id}); },
  planType({currentTarget:{dataset:{id}}}) {
    const isInterval = id === 'interval';
    this.setData({isInterval, 'plan.interval':isInterval ? this.data.plan.interval || 60 : 0});
  },
  planKinds({detail}) { this.setData({'plan.kinds':detail.value,'plan.kindsMap':pickedKinds(detail.value)}); },
  closePlan() { this.setData({planEditor:false}); },
  savePlan() {
    const {kindsMap,...plan}=this.data.plan;
    if (!plan.kinds.length) return wx.showToast({title:'请至少选一张卡片',icon:'none'});
    if (this.data.isInterval && (!Number.isInteger(plan.interval) || plan.interval < 5 || plan.interval > 1440)) {
      return wx.showToast({title:'间隔应为 5 到 1440 分钟',icon:'none'});
    }
    const item={...plan,id:plan.id || String(Date.now()),interval:plan.interval ? Math.max(5,Math.min(1440,plan.interval)) : 0};
    this.commit({plans:[...this.state.plans.filter(entry=>entry.id!==item.id),item]});
    this.closePlan();
  },
  async removePlan() {
    const answer=await call('showModal',{title:'删除该计划'});
    if (!answer.confirm) return;
    this.commit({plans:this.state.plans.filter(entry=>entry.id!==this.data.plan.id)});
    this.closePlan();
  },
  async checkSchedule() {
    if (!this.visible || !this.canvas || this.data.busy || this.data.importingPhotos || this.consumingMaterials || !this.state.device ||
        this.data.scanning || this.data.artworkBusy || this.planRunning) return;
    const now=new Date();
    const plans=duePlans(this.state.plans,now);
    if (!plans.length) return;
    this.planRunning=true;
    try {
      for (const plan of plans) {
        if (!this.visible || this.data.busy) break;
        this.commit({plans:this.state.plans.map(entry=>entry.id===plan.id?{...entry,last:stamp(now)+' '+clock(now)}:entry)});
        const planDeadline=Date.now()+55000;
        const kind=plan.kinds[Math.floor(Math.random()*plan.kinds.length)];
        const options={scheduled:true};
        let selected=kind;
        if(plan.kinds.length>1) {
          const candidates=[kind,...plan.kinds.filter(k=>k!==kind).sort(()=>Math.random()-.5)];
          let ready=false;
          for(const candidate of candidates) {
            if(!this.visible||Date.now()>=planDeadline)break;
            const started=Date.now();
            try {
              const patch=await withDeadline((async()=>{
                if(candidate.startsWith('scene:'))return {scene:await this.pickScene(candidate.slice(6),await randomItems(candidate.slice(6),preferredFor(this.state,candidate.slice(6))))};
                if(this.board(candidate))return {content:await this.updateBoard(this.board(candidate),{commit:false})};
                if(this.state.online&&this.canRefresh(candidate))return {content:await refreshContent(this.feedKind(candidate),this.state,{strict:true})};
                return {};
              })(),Math.min(15000,Math.max(1,planDeadline-Date.now())));
              if(!this.visible)break;
              if(patch.content)this.commit(patch.content);
              if(patch.scene)options.scene=patch.scene;
              selected=candidate;options.prepared=true;ready=true;break;
            } catch(error) {
              this.commit({history:[{id:Date.now()+'-fetch',time:stamp(now)+' '+clock(now),kind:candidate,title:this.kindName(candidate),confirmed:false,
                detail:'获取失败：'+message(error)+' · '+Math.round((Date.now()-started)/1000)+'秒 · 换另一张'},...this.state.history].slice(0,30)});
            }
          }
          if(!ready)continue;
        }
        if (selected==='photo' && this.state.photos.length) {
          const pool=this.state.photos.filter(photo=>photo.id!==this.state.lastScheduledPhoto);
          options.photo=pool.length ? pool[Math.floor(Math.random()*pool.length)] : this.state.photos[0];
        }
        this.commit({plans:this.state.plans.map(entry=>entry.id===plan.id ? {...entry,last:stamp(now)+' '+clock(now)} : entry),
          lastScheduledPhoto:options.photo?.id || this.state.lastScheduledPhoto});
        await this.sendKind(selected,options);
      }
    } finally { this.planRunning=false; }
  },
};
