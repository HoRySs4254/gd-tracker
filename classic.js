// RobTop's star awards do not follow the online difficulty scale.
const classicRatings=[
  null,'Easy','Easy','Normal','Normal','Hard','Hard','Harder','Harder','Harder',
  'Insane','Insane','Insane','Insane','Demon','Insane','Insane','Harder',
  'Demon','Harder','Demon','Insane','Insane'
];
function classicDifficulty(id,fallback){
  const match=/^(?:level:)?([1-9]\d*)-local$/.exec(id);
  return (match&&classicRatings[Number(match[1])])||fallback;
}
