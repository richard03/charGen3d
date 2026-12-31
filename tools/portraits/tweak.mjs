// Druhé kolo úprav podle srovnání: vlasy, vousy, krk a podbradek
export const H={
0:{length:.44,sides:.5,messy:.65,volume:.45,part:'left',nape:.4},1:{length:.86,wisps:.5,part:'center',volume:.6},3:{tie:'bun',length:.5,messy:.7,curl:.4,volume:.5,wisps:.9},4:{length:.7,messy:.5,volume:.5,wisps:.2},
2:{length:.05},5:{length:.08},12:{length:.05},28:{length:.05,crown:'receding'},30:{length:.06},39:{length:.08,crown:'full'},60:{length:.1},75:{length:.07},90:{length:.07},
6:{length:.4,volume:.1,sides:.35},7:{length:.42,curl:.6,messy:.7,fringe:.15,comb:'forward',volume:.7,sides:.45},8:{tie:'sidebraid',length:.82},9:{length:.8,behind:.6,volume:.2},10:{length:.72,wisps:.15},11:{length:.7,wisps:.2},
13:{length:.88,wisps:.6,volume:.5},15:{length:.48,volume:.2,sides:.6},16:{length:.44,curl:.6,messy:.6,volume:.5,sides:.8,nape:.3},17:{length:.86,volume:.35},18:{length:.69,volume:.5},19:{length:.4,volume:.25,sides:.35},
20:{length:.72,behind:.8,volume:.3},21:{length:.88,wisps:.4,volume:.5},22:{length:.26,volume:.1,sides:.4},24:{length:.32,volume:.45},25:{length:.62,messy:.6,volume:.35,behind:.7,part:'left',comb:'side'},26:{length:.36,volume:.1,sides:.6},
27:{length:.42,volume:.1,sides:.35},29:{length:.16,sides:.5,volume:.05},32:{length:.4,sides:.35,fringe:.12,messy:.8,comb:'forward',volume:.6},33:{length:.6,messy:.55,volume:.5,part:'left',behind:.6},34:{length:.14,sides:.05},35:{length:.7,volume:.45},
36:{length:.62,messy:.6,volume:.45,behind:.6,part:'left',comb:'side'},37:{length:.22,volume:.25},38:{length:.88,wisps:.7,volume:.5},40:{tie:'none',length:.82,comb:'back',behind:1,messy:.15,volume:.15},41:{length:.5,volume:.8,sides:.04,comb:'side',part:'right'},
42:{length:.75,messy:.15,volume:.55},43:{length:.48,sides:.3,volume:.9,part:'right'},44:{messy:.35,volume:.45,length:.7,wisps:.2},45:{length:.74,volume:.3},46:{length:.7,volume:.5},47:{length:.7,curl:.6,messy:.7,volume:.6},
48:{length:.34,volume:.05,sides:.6},50:{length:.88,volume:.55},51:{length:.76,behind:.8,part:'center',comb:'side',volume:.2,messy:.1},52:{length:.4,volume:.2,sides:.5},53:{length:.74,wisps:.35},54:{length:.64,messy:.6,volume:.55,fringe:.3,part:'right'},
55:{length:.88,wisps:.5,volume:.55},56:{length:.44,sides:.4,messy:.55,volume:.6},58:{length:.71,volume:.5},59:{length:.36,volume:.2,sides:.35},61:{length:.74,behind:.7,part:'center',comb:'side',volume:.3},62:{length:.3,volume:.1,sides:.5},
63:{length:.72,messy:.6,volume:.5,wisps:.5},64:{length:.46,sides:.5,messy:.65,volume:.55,fringe:0},65:{length:.32,sides:.5},66:{length:.69,volume:.45,behind:.4},67:{length:.46,curl:.5,messy:.7,volume:.7,fringe:.1,part:'left',comb:'side',sides:.6,nape:.45},
68:{length:.86,behind:.6,volume:.3},69:{length:.72,behind:.7,volume:.15},70:{tie:'sidebraid',length:.84,wisps:.35,volume:.5},71:{length:.2,sides:.6,messy:.5},57:{length:.1},72:{length:.76,behind:1,volume:.1},73:{length:.86,wisps:.4,volume:.5},
74:{length:.8,behind:1,volume:.15},76:{length:.38,volume:.05,sides:.6},77:{length:.02},78:{length:.9,behind:.5,wisps:.3,volume:.15},79:{length:.18,sides:.06},80:{length:.69,volume:.5,behind:.3},81:{length:.87,behind:.5,volume:.3},
82:{length:.8},83:{length:.78,behind:1,volume:.12},84:{length:.46,curl:.3,messy:.6,volume:.45,sides:.6,nape:.5},85:{length:.74,wisps:.1},86:{length:.46,curl:.45,messy:.6,volume:.5,sides:.8,nape:.4},88:{length:.76,messy:.7,volume:.35,behind:.4,part:'left'},
14:{length:0},23:{length:0},87:{length:0},89:{length:.02},31:{length:.01},49:{length:0}};
export const B={6:{mustache:.13,chin:.12,soul:.12},9:{mustache:.12,chin:.17,soul:.1,join:false},15:{chin:.52,jaw:.26,mustache:.3},16:{chin:.48,jaw:.36,mustache:.36},20:{mustache:.24,chin:.28,jaw:.2},22:{mustache:.1,chin:.14,jaw:.09,burns:.09,join:false},
23:{mustache:.07,chin:.14,soul:.12},27:{chin:.5,jaw:.3,mustache:.32},28:{mustache:.2,chin:.24,soul:.15,join:false},34:{mustache:.1},39:{chin:.52,jaw:.32,mustache:.32},41:{chin:.56,jaw:.38,mustache:.36},43:{mustache:.2},49:{chin:.52,jaw:.32,mustache:.32},
51:{chin:.16,soul:.1,mustache:.05},56:{mustache:.36,tip:'none'},59:{mustache:.1},61:{mustache:.18,chin:.34,soul:.12,join:false},67:{mustache:.14,chin:.18,soul:.1},77:{mustache:.3},84:{chin:.3,jaw:.22,mustache:.3},86:{mustache:.25},87:{burns:.2},89:{chin:.36,jaw:.2,mustache:.14},11:{chin:.36,jaw:.24,mustache:.36},10:{mustache:.34},65:{mustache:.4},14:{mustache:.36}};
export const S={2:{doubleChin:.8,neckWidth:.7},14:{doubleChin:.4,neckWidth:.5},26:{doubleChin:.5,neckWidth:.5},28:{doubleChin:.7,neckWidth:.7},31:{doubleChin:.7,neckWidth:.7},37:{doubleChin:.4,neckWidth:.5},39:{neckWidth:.3},46:{doubleChin:.3},62:{doubleChin:.6,neckWidth:.6},65:{doubleChin:1,neckWidth:.8},71:{doubleChin:.4,neckWidth:.4},88:{doubleChin:.3},57:{thinning:.6}};
export const FEMALE={neckWidth:-.55,neckLength:.35};
Object.assign(H[40],{messy:.05});
for(const n of [18,35,46,58,66,80]) H[n].length=.685;
Object.assign(H[54],{fringe:0,volume:.6}); H[91]={fringe:0,length:.6,comb:'back',part:'none',volume:.1,behind:1};
Object.assign(H[57],{length:.045,crown:'balding'}); delete S[57]; Object.assign(H[71],{length:.2});
H[82]={tie:'none',crown:'full',length:.82,comb:'back',behind:1,wisps:.7,volume:.15,messy:.2};
Object.assign(H[78],{behind:1,wisps:.8});Object.assign(H[9],{wisps:.4});Object.assign(H[20],{wisps:.3});Object.assign(H[69],{wisps:.3});Object.assign(H[61],{wisps:.5,behind:1});Object.assign(H[68],{wisps:.4,behind:1});Object.assign(H[81],{behind:1,wisps:.3});Object.assign(H[88],{behind:1,wisps:.5});
B[56]={mustache:.4,tip:'curled'};B[43]={mustache:.25};B[77]={mustache:.32};
Object.assign(H[28],{length:.058});Object.assign(H[2],{length:.058});Object.assign(H[12],{length:.055});
delete H[66].behind;
