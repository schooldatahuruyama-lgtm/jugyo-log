// 授業ごとのヒントは端末内で選ぶ。生徒の記録や入力した用語は使わない。
import { cleanTerm, lessonTerms } from './term-logic.js';

export function reflectionPrompts(lesson) {
  const title = cleanTerm(lesson?.title);
  const terms = lessonTerms(lesson).map(({ text }) => text);
  const topic = [title, ...terms].join(' ');
  if ((topic.includes('電流計') && topic.includes('電圧計')) || title === '電流と電圧の関係') {
    return {
      learned: ['電流計と電圧計は、それぞれどこにつないだ？', '二つの計器のつなぎ方を比べると、…'],
      question: ['二つの計器で、つなぎ方が違うのはなぜかな？', 'どうして電圧計は…'],
    };
  }
  if (topic.includes('オームの法則')) {
    return {
      learned: ['同じ抵抗器で、電圧を変えると電流はどうなる？', '電圧を2倍にすると、…'],
      question: ['抵抗器を変えたら、どうなるかな？', '抵抗の大きさを変えたときに、…'],
    };
  }
  if (topic.includes('磁界') && /磁石|方位磁針/.test(topic)) {
    return {
      learned: ['磁石の近くで、方位磁針はどこを向く？', '方位磁針の向きを線で結ぶと、…'],
      question: ['磁石から離れると、何が変わるかな？', '磁石との距離を変えたら、…'],
    };
  }
  if (/質量保存|化学変化と質量/.test(topic)) {
    return {
      learned: ['反応の前と後で、全体の質量はどうなる？', '反応する前と比べると、…'],
      question: ['気体が出る場合に、確かめたいことは？', '気体が外に出ると、…'],
    };
  }
  if (/道管|植物の水の通り道|植物のつくりとはたらき/.test(topic)) {
    return {
      learned: ['根から吸った水は、植物のどこを通る？', '水の通り道について分かったのは、…'],
      question: ['水が葉まで届く仕組みで気になることは？', '根から吸った水はどうやって…'],
    };
  }
  if (/雲のでき方|雲の発生/.test(topic)) {
    return {
      learned: ['空気が膨らむと、温度はどう変わる？', '空気の温度が下がると、…'],
      question: ['雲ができる条件で、もっと確かめたいことは？', '空気に含まれる水蒸気の量が変わると、…'],
    };
  }

  // 重要用語がない授業や、長い授業名でも、短い言葉で書き始められるようにする。
  const word = terms[0] || (title.length <= 20 ? title : '');
  return {
    learned: [word ? `「${word}」について、どんなことに気づいた？` : '今日の授業で、初めて気づいたことは？',
      '今日の授業で分かったのは、…'],
    question: [word ? `「${terms[1] || word}」について、もっと知りたいことは？` : 'もう一度確かめたいことは何かな？',
      'まだよく分からないのは、…'],
  };
}
