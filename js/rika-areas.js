// 理科クエストの教材と対応する領域・ステージ。教材の追加時は rika-units.js と一緒に更新する。
export const RIKA_AREAS = {
  'basics': [
    { id: 'bas-observe', title: '観察の道具', stages: ['bas-1', 'bas-2', 'bas-3', 'basics-dr1', 'basics-kq1', 'basics-kq2', 'basics-kq3'] },
    { id: 'bas-experiment', title: '実験の基本', stages: ['bas-4', 'basics-kq4'] },
  ],
  'light': [
    { id: 'straight', title: '光の直進', stages: ['straight-1', 'straight-2'] },
    { id: 'reflect', title: '光の反射', stages: ['reflect-1', 'reflect-2', 'light-mp1'] },
    { id: 'refract', title: '光の屈折', stages: ['refract-1', 'refract-2', 'light-mp2', 'light-dr1', 'light-kq1'] },
    { id: 'lens', title: '凸レンズ', stages: ['lens-1', 'lens-2', 'light-mp3', 'light-mp4', 'light-dr2'] },
  ],
  'sound': [
    { id: 'travel', title: '音の伝わり方', stages: ['sound-1', 'sound-2', 'sound-mp1', 'sound-mp2', 'sound-kq1'] },
    { id: 'pitch', title: '音の大きさと高さ', stages: ['sound-3', 'sound-4', 'sound-mp3', 'sound-dr1'] },
  ],
  'force': [
    { id: 'what', title: '力とは', stages: ['force-1', 'force-2', 'force-mp1', 'force-dr1'] },
    { id: 'spring', title: '力の大きさ', stages: ['force-3', 'force-4', 'force-mp2', 'force-dr2'] },
  ],
  'substance': [
    { id: 'props', title: '物質の性質', stages: ['sub-1', 'sub-2', 'substance-mp1', 'substance-mp2', 'substance-mp3', 'substance-dr1', 'substance-kq1', 'substance-kq2'] },
    { id: 'gas', title: '気体の性質', stages: ['sub-3', 'sub-4', 'substance-mp4', 'substance-mp5', 'substance-dr2', 'substance-kq3', 'substance-kq4'] },
  ],
  'solution': [
    { id: 'dissolve', title: '水にとける', stages: ['sol-1', 'sol-2', 'solution-mp1', 'solution-mp2', 'solution-kq1'] },
    { id: 'sol-solubility', title: '溶解度', stages: ['sol-3', 'sol-4', 'solution-mp3', 'solution-mp4', 'solution-dr1'] },
  ],
  'state-change': [
    { id: 'state', title: '状態変化と粒子', stages: ['state-1', 'state-2', 'state-change-mp1', 'state-change-mp2', 'state-change-dr1', 'state-change-kq1'] },
    { id: 'sc-distill', title: '混合物を分ける', stages: ['state-3', 'state-4', 'state-change-mp3', 'state-change-mp4'] },
  ],
  'plants': [
    { id: 'pl-flower', title: '花と種子', stages: ['plants-1', 'plants-2', 'plants-mp1', 'plants-mp2', 'plants-dr1', 'plants-kq1', 'plants-kq2'] },
    { id: 'body', title: 'からだのつくりと分類', stages: ['plants-3', 'plants-4', 'plants-mp3', 'plants-mp4', 'plants-dr2', 'plants-kq3', 'plants-kq4'] },
  ],
  'animals': [
    { id: 'vertebrate', title: 'セキツイ動物', stages: ['animals-1', 'animals-2', 'animals-mp1', 'animals-dr1', 'animals-kq1', 'animals-kq2'] },
    { id: 'invertebrate', title: '無セキツイ動物', stages: ['animals-3', 'animals-4', 'animals-mp2', 'animals-dr2', 'animals-kq3'] },
  ],
  'volcano': [
    { id: 'volcano', title: '火山', stages: ['volcano-1', 'volcano-2', 'volcano-mp1', 'volcano-mp2', 'volcano-dr1', 'volcano-kq1'] },
    { id: 'quake', title: '地震', stages: ['volcano-3', 'volcano-4', 'volcano-mp3', 'volcano-mp4', 'volcano-dr2', 'volcano-kq2'] },
  ],
  'strata': [
    { id: 'form', title: '地層のでき方', stages: ['strata-1', 'strata-2', 'strata-mp1'] },
    { id: 'history', title: '地層から読み取る', stages: ['strata-3', 'strata-4', 'strata-mp2', 'strata-dr1', 'strata-kq1'] },
  ],
  'chemical-change': [
    { id: 'atom', title: '物質のなりたち', stages: ['chem-1', 'chem-2', 'chemical-change-mp1', 'chemical-change-mp2', 'chemical-change-mp3', 'chemical-change-mp4', 'chemical-change-dr1', 'chemical-change-dr2', 'chemical-change-dr3', 'chemical-change-kq1', 'chemical-change-kq2'] },
    { id: 'reaction', title: '化学変化と質量', stages: ['chem-3', 'chem-4', 'chemical-change-mp5', 'chemical-change-mp6', 'chemical-change-mp7', 'chemical-change-mp8', 'chemical-change-mp9', 'chemical-change-mp10', 'chemical-change-dr4', 'chemical-change-dr5', 'chemical-change-dr6', 'chemical-change-dr7', 'chemical-change-kq3'] },
  ],
  'body': [
    { id: 'cell', title: '細胞と植物のはたらき', stages: ['body-1', 'body-2', 'body-mp1', 'body-mp2', 'body-mp3', 'body-mp4', 'body-dr1', 'body-dr2', 'body-dr3', 'body-kq1'] },
    { id: 'organ', title: '動物のからだ', stages: ['body-3', 'body-4', 'body-mp5', 'body-mp6', 'body-mp7', 'body-mp8', 'body-mp9', 'body-mp10', 'body-mp11', 'body-dr4', 'body-dr5', 'body-dr6', 'body-kq2', 'body-kq3'] },
  ],
  'electricity': [
    { id: 'circuit', title: '回路と電流・電圧', stages: ['elec-1', 'elec-2', 'electricity-mp1', 'electricity-mp2', 'electricity-mp3', 'electricity-mp4', 'electricity-mp5', 'electricity-mp6', 'electricity-mp7', 'electricity-mp8', 'electricity-dr1', 'electricity-dr2', 'electricity-dr3', 'electricity-kq1'] },
    { id: 'el-energy', title: '電気のはたらき', stages: ['elec-3', 'elec-4', 'electricity-mp9', 'electricity-mp10', 'electricity-mp11', 'electricity-mp12', 'electricity-mp13', 'electricity-mp14', 'electricity-mp15', 'electricity-mp16', 'electricity-dr4', 'electricity-dr5', 'electricity-dr6', 'electricity-kq2', 'electricity-kq3'] },
  ],
  'weather': [
    { id: 'air', title: '大気と水蒸気', stages: ['weather-1', 'weather-2', 'weather-mp1', 'weather-mp2', 'weather-mp3', 'weather-mp4', 'weather-mp5', 'weather-mp6', 'weather-mp7', 'weather-dr1', 'weather-dr2', 'weather-dr3', 'weather-dr4', 'weather-kq1'] },
    { id: 'front', title: '前線と天気の変化', stages: ['weather-3', 'weather-4', 'weather-mp8', 'weather-mp9', 'weather-mp10', 'weather-mp11', 'weather-mp12', 'weather-mp13', 'weather-mp14', 'weather-dr5', 'weather-dr6', 'weather-dr7', 'weather-kq2', 'weather-kq3'] },
  ],
  'motion': [
    { id: 'mo-force', title: '力と運動', stages: ['motion-1', 'motion-2', 'motion-mp1', 'motion-mp2', 'motion-mp3', 'motion-mp4', 'motion-mp5', 'motion-mp6', 'motion-dr1', 'motion-dr2', 'motion-dr3', 'motion-dr4', 'motion-kq1', 'motion-kq2', 'motion-kq3'] },
    { id: 'mo-energy', title: '運動とエネルギー', stages: ['motion-3', 'motion-4', 'motion-mp7', 'motion-mp8', 'motion-mp9', 'motion-mp10', 'motion-mp11', 'motion-mp12', 'motion-dr5', 'motion-dr6', 'motion-kq4', 'motion-kq5'] },
  ],
  'ion': [
    { id: 'io-ion', title: '水溶液とイオン', stages: ['ion-1', 'ion-2', 'ion-mp1', 'ion-mp2', 'ion-mp3', 'ion-mp4', 'ion-mp5', 'ion-mp6', 'ion-dr1', 'ion-dr2', 'ion-dr5', 'ion-dr6', 'ion-kq1', 'ion-kq2'] },
    { id: 'io-acid', title: '酸・アルカリと中和', stages: ['ion-3', 'ion-4', 'ion-mp7', 'ion-mp8', 'ion-mp9', 'ion-mp10', 'ion-dr3', 'ion-dr4', 'ion-kq3'] },
  ],
  'heredity': [
    { id: 'he-cell', title: '細胞分裂と生殖', stages: ['life-1', 'life-2', 'heredity-mp1', 'heredity-mp2', 'heredity-mp3', 'heredity-dr2', 'heredity-dr3', 'heredity-kq1'] },
    { id: 'he-gene', title: '遺伝と進化', stages: ['life-3', 'life-4', 'heredity-mp4', 'heredity-mp5', 'heredity-dr1', 'heredity-dr4', 'heredity-dr5', 'heredity-dr6', 'heredity-kq2', 'heredity-kq3'] },
  ],
  'space': [
    { id: 'sp-earth', title: '地球の動きと天体の見え方', stages: ['space-1', 'space-2', 'space-mp2', 'space-mp3', 'space-mp4', 'space-mp5', 'space-mp6', 'space-mp7', 'space-mp8', 'space-dr1', 'space-dr2', 'space-kq1', 'space-kq2'] },
    { id: 'sp-solar', title: '太陽系', stages: ['space-3', 'space-4', 'space-mp1', 'space-mp9', 'space-mp10', 'space-dr3', 'space-dr4', 'space-dr5', 'space-kq3', 'space-kq4', 'space-kq5', 'space-kq6'] },
  ],
  'nature': [
    { id: 'na-ecosystem', title: '生態系', stages: ['nature-1', 'nature-2', 'nature-mp1', 'nature-mp2', 'nature-dr1'] },
    { id: 'na-human', title: '人間と環境', stages: ['nature-3', 'nature-4', 'nature-mp3', 'nature-dr2'] },
  ],
};
