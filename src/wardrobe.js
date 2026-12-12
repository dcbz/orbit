import { SKINS, skinHex } from './race-rules.js';
import { ACHIEVEMENTS, ALL_STAR_ACHIEVEMENT, ARENA_RATINGS, COSMETICS,
  MULTIPLAYER_ACHIEVEMENT, PETS, SOLO_SCORE_ACHIEVEMENT } from './progression.js';
import { LETTER_HUNTS } from './letter-hunt.js';

export const skinName=index=>SKINS[index]?.name ?? 'Classic';
export const skinSwatch=index=>`#${skinHex(index).toString(16).padStart(6,'0')}`;

const defaultAngle=.72;
function optionButton(name,className) {
  const button=document.createElement('button');
  button.type='button';
  button.className=className;
  const label=document.createElement('span');
  label.textContent=name;
  button.append(label);
  return button;
}

export function createWardrobe(store,maps,getSkin,saveSkin,drawPreview,onOpen) {
  const dialog=document.querySelector('#wardrobe-dialog');
  const canvas=dialog.querySelector('canvas');
  const options=dialog.querySelector('.wardrobe-options');
  const save=dialog.querySelector('#wardrobe-save');
  const reset=dialog.querySelector('#wardrobe-reset');
  const status=dialog.querySelector('#wardrobe-status');
  const gearHint=dialog.querySelector('#wardrobe-gear-hint');
  const petHint=dialog.querySelector('#wardrobe-pet-hint');
  let draft, angle=defaultAngle, pointer, lastX, renderId;
  const equipped=()=>({skin:getSkin(),gear:store.equipped,pet:store.equippedPet});
  const choices=[];
  const gearRequirements=Object.fromEntries(Object.entries(ARENA_RATINGS).map(([map,{scores,reward}])=>
    [reward,`Earn ${scores[2].toLocaleString()} points in ${maps[map].title}.`]));
  for (const achievement of ACHIEVEMENTS) if (achievement.reward)
    gearRequirements[achievement.reward]=`Earn ${achievement.name}.`;
  gearRequirements[MULTIPLAYER_ACHIEVEMENT.reward]=`Earn ${MULTIPLAYER_ACHIEVEMENT.name} in multiplayer.`;
  gearRequirements[SOLO_SCORE_ACHIEVEMENT.reward]=`Score ${SOLO_SCORE_ACHIEVEMENT.target.toLocaleString()} points in one solo run.`;
  const petRequirements=Object.fromEntries(Object.entries(LETTER_HUNTS).map(([map,{pet}])=>
    [pet,`Finish the SNAKE hunt in ${maps[map].title}.`]));
  petRequirements[ALL_STAR_ACHIEVEMENT.pet]='Earn three solo stars in every habitat.';

  function addChoice(container,key,value,button,unlocked=()=>true) {
    choices.push({button,key,value,unlocked});
    button.addEventListener('click',()=>{draft[key]=value;refresh();});
    container.append(button);
  }
  const colors=options.querySelector('#wardrobe-colors');
  for (const [index] of SKINS.entries()) {
    const button=optionButton(skinName(index),'wardrobe-color');
    button.dataset.skin=index;
    const swatch=document.createElement('span');
    swatch.className='skin-swatch';
    swatch.style.setProperty('--swatch',skinSwatch(index));
    swatch.setAttribute('aria-hidden','true');
    button.prepend(swatch);
    addChoice(colors,'skin',index,button);
  }

  function inventory(selector,key,items,empty,unlocked) {
    const container=options.querySelector(selector);
    for (const id of [null,...Object.keys(items)]) {
      const item=items[id];
      const button=optionButton(item?.name ?? empty,'wardrobe-item');
      button.dataset[key]=id ?? '';
      if (item) {
        button.dataset.theme=item.theme;
        if (item.species) button.setAttribute('aria-label',`${item.name}, ${item.species}`);
      }
      const lock=document.createElement('small');
      lock.textContent='Locked';
      lock.className='wardrobe-lock';
      button.append(lock);
      addChoice(container,key,id,button,()=>unlocked(id));
    }
  }
  inventory('#wardrobe-gear','gear',COSMETICS,'No headgear',store.isUnlocked);
  inventory('#wardrobe-pets','pet',PETS,'No companion',store.isPetUnlocked);

  function renderSoon() {
    if (renderId) return;
    renderId=requestAnimationFrame(()=>{
      renderId=0;
      if (dialog.open) drawPreview(canvas,draft,angle);
    });
  }

  function refresh() {
    if (!dialog.open) return;
    const current=equipped();
    const dirty=Object.keys(current).some(key=>current[key]!==draft[key]);
    const gearLocked=!store.isUnlocked(draft.gear), petLocked=!store.isPetUnlocked(draft.pet);
    for (const {button,key,value,unlocked} of choices) {
      button.setAttribute('aria-pressed',String(draft[key]===value));
      const lock=button.querySelector('.wardrobe-lock');
      if (lock) lock.hidden=unlocked();
    }
    gearHint.textContent=gearLocked ? gearRequirements[draft.gear] : '';
    petHint.textContent=petLocked ? petRequirements[draft.pet] : PETS[draft.pet]?.species ?? '';
    const message=gearLocked || petLocked ? 'Previewing locked items' : dirty ? 'Unsaved look' : 'Current look';
    if (status.textContent!==message) status.textContent=message;
    reset.disabled=!dirty;
    save.disabled=!dirty || gearLocked || petLocked;
    canvas.style.setProperty('--preview-tint',skinSwatch(draft.skin));
    renderSoon();
  }

  function revealSelections() {
    for (const row of options.querySelectorAll('.wardrobe-items')) {
      const selected=row.querySelector('[aria-pressed="true"]');
      if (row.scrollWidth<=row.clientWidth) continue;
      const outer=row.getBoundingClientRect(), inner=selected.getBoundingClientRect();
      if (inner.left<outer.left || inner.right>outer.right) row.scrollLeft+=inner.left-outer.left-1;
    }
  }

  for (const button of document.querySelectorAll('[data-open-wardrobe]')) button.addEventListener('click',()=>{
    onOpen();
    store.reload();
    draft=equipped();
    angle=defaultAngle;
    dialog.showModal();
    options.scrollTop=0;
    for (const row of options.querySelectorAll('.wardrobe-items')) row.scrollLeft=0;
    refresh();
    revealSelections();
  });
  save.addEventListener('click',()=>{
    if (!store.equipLook(draft.gear,draft.pet)) {refresh();return;}
    saveSkin(draft.skin);
    dialog.close();
  });
  reset.addEventListener('click',()=>{draft=equipped();refresh();revealSelections();});
  for (const button of dialog.querySelectorAll('[data-turn]')) button.addEventListener('click',()=>{
    angle+=Number(button.dataset.turn)*Math.PI/6;
    renderSoon();
  });
  canvas.addEventListener('pointerdown',event=>{
    if (pointer!==undefined || !event.isPrimary || event.button!==0) return;
    pointer=event.pointerId;
    lastX=event.clientX;
    canvas.setPointerCapture(pointer);
  });
  canvas.addEventListener('pointermove',event=>{
    if (event.pointerId!==pointer) return;
    angle-=(event.clientX-lastX)*.011;
    lastX=event.clientX;
    renderSoon();
  });
  canvas.addEventListener('lostpointercapture',()=>{pointer=undefined;});
  dialog.addEventListener('close',()=>{
    if (renderId) cancelAnimationFrame(renderId);
    renderId=0;
    pointer=undefined;
  });
  return {refresh,close(){if (dialog.open) dialog.close();}};
}
