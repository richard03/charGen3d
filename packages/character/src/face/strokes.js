// Tahy tuší pro styl 2D, které se mění s postavou: vrásky podle věku a nálady a strniště podle tvaru vousů.
// Tvary vycházejí z kreslených portrétů, ale počítají se v shaderu, aby seděly k obočí, ústům i délce vousů
// a mohly plynule sílit. Pevnou kresbu očí, nosu a tváří má drawn.js. Souřadnice jsou klidové, v mm od středu očí.

export const strokeUniforms = 'uniform vec4 mood; uniform float weary; uniform float stubble;\n';

export const strokeFunctions = `
  // Prohnutý tah od a do b, který se ke koncům ztenčuje. S rostoucí silou (0–1) se prodlužuje a tloustne.
  // bow je prohnutí v mm, kladné vlevo od směru tahu.
  float inkStroke(vec2 p, vec2 a, vec2 b, float bow, float width, float amount, float px) {
    if (amount < 0.02) return 0.0;
    vec2 way = b - a;
    float size = length(way);
    way /= size;
    float t = dot(p - a, way) / size;
    float s = t / mix(0.4, 1.0, amount);
    if (s <= 0.0 || s >= 1.0) return 0.0;
    float off = dot(p - a, vec2(-way.y, way.x)) - bow * 4.0 * t * (1.0 - t);
    float w = width * mix(0.45, 1.0, amount) * pow(sin(3.1416 * s), 0.7);
    float soft = 0.45 * px;
    return smoothstep(-soft, soft, w - abs(off)) * min(1.0, w / (0.35 * px)) * smoothstep(0.02, 0.2, amount);
  }
`;

// Vrásky. Navazuje na skinWrinkles (faceXY, age, pixel), běží před změnou eye.y víčkem.
export const inkWrinkles = `
  if (inked > 0.0 && vHead.z > 0.0 && pixel < 4.5) {
    float years = skinDetail.y;
    float happy = clamp(motion.y, 0.0, 1.0), sour = clamp(-motion.y, 0.0, 1.0);
    float frown = clamp(0.65 * mood.z + 0.5 * max(0.0, -mood.y), 0.0, 1.0);
    float raised = clamp(0.8 * max(0.0, mood.x) + 0.45 * max(0.0, mood.y), 0.0, 1.0);
    vec2 p = faceXY + 1.3 * vec2(skinNoise(skinUV * 0.09), skinNoise(skinUV * 0.09 + 7.0)); // obě půlky nejsou stejné
    float ink = 0.0;
    // Zamračení: svislé tahy od vnitřních konců obočí, příčka u kořene nosu a oblouček nad obočím.
    float browAt = browLine[0] - 3.0 * skinDetail.w;
    float knit = max(frown, drawnCells[0] >= 0.0 ? 0.0 : 0.55 * smoothstep(0.3, 0.95, years)); // věk už nese předloha, náladu ne
    ink = max(ink, inkStroke(p, vec2(7.6, browAt - 5.0), vec2(9.0, browAt + 17.0), 2.4, 1.0, knit, pixel));
    ink = max(ink, inkStroke(p, vec2(3.0, browAt + 1.0), vec2(3.4, browAt + 11.0), 0.5, 0.65, (skinUV.x > 0.0 ? 1.0 : 0.6) * smoothstep(0.35, 1.0, knit), pixel));
    ink = max(ink, inkStroke(skinUV + p - faceXY, vec2(-6.0, browAt - 12.0), vec2(6.5, browAt - 11.5), -0.8, 0.45, smoothstep(0.4, 1.0, min(frown, 2.0 * knit)), pixel));
    ink = max(ink, inkStroke(p, vec2(14.0, browAt + 10.0), vec2(33.0, browAt + 17.0), 2.5, 0.45, smoothstep(0.5, 1.0, min(frown, 2.0 * knit)), pixel));
    // Čelo: s věkem a zvednutým obočím přibývají přerušované vlnky.
    if (drawnCells[4] < 0.0 && faceXY.y > 26.0 && faceXY.y < 66.0) for (int k = 0; k < 4; k++) {
      float fk = float(k);
      float fold = max(smoothstep(0.2 + 0.17 * fk, 0.55 + 0.17 * fk, years), smoothstep(0.15 + 0.25 * fk, 0.7 + 0.25 * fk, raised));
      float reach = 31.0 - 4.0 * fk - 9.0 * fract(fk * 0.618 + 0.4);
      float wave = 1.5 * cos(skinUV.x * 0.13 + 0.3 * fk) + 1.2 * skinNoise(skinUV * 0.07 + fk * 5.0);
      float gap = smoothstep(-0.34, -0.16, skinNoise(vec2(skinUV.x * 0.11, fk * 4.7)));
      ink = max(ink, gap * inkStroke(vec2(skinUV.x, faceXY.y - wave), vec2(-reach, 33.0 + 7.5 * fk), vec2(reach * 0.94, 33.5 + 7.5 * fk), 0.0, 0.55, fold, pixel));
    }
    // Pod okem: váček a pod ním kratší tah. Únava je ukáže i na mladé tváři a kůži kolem ztmaví.
    float bare = drawnCells[1] < 0.0 ? 1.0 : 0.0, around = drawnCells[5] < 0.0 ? 1.0 : 0.0; // kresba očí a úst už tahy má
    float bag = max(smoothstep(0.25, 0.95, years) * bare, 0.75 * weary);
    ink = max(ink, inkStroke(eye.xy, vec2(-9.0, -10.0), vec2(9.0, -12.5), -4.0, 0.5, bag, pixel));
    ink = max(ink, inkStroke(eye.xy, vec2(-7.0, -15.5), vec2(3.0, -19.5), -1.6, 0.4, smoothstep(0.45, 1.0, bag), pixel));
    diffuseColor.rgb *= 1.0 - inked * 0.3 * weary * patchAt(eye.xy, vec2(-1.0, -12.0), vec2(11.0, 5.0)) * vec3(0.8, 1.0, 0.85);
    // Vějířek u vnějšího koutku.
    float fan = smoothstep(0.25, 0.9, years) * bare;
    for (int k = 0; k < 3; k++) {
      float fk = float(k);
      ink = max(ink, inkStroke(eye.xy, vec2(17.0, 1.5 - 3.2 * fk), vec2(26.0 - fk, 5.0 - 6.5 * fk), 0.6 - 0.6 * fk, 0.42, fan, pixel));
    }
    // Od nosního křídla obloukem kolem úst. Při úsměvu ji nahradí závorka u koutku.
    vec2 corner = vec2(lipShape.y, lipShape.x) * 1000.0;
    float cheekFold = around * max(smoothstep(0.12, 0.85, years), 0.3 * smoothstep(0.35, 1.0, sour) + 0.12 * frown) * (1.0 - smoothstep(0.1, 0.6, happy));
    ink = max(ink, inkStroke(p, vec2(17.5, -37.0), corner + vec2(8.0, -5.0), 3.4, 0.75, cheekFold, pixel));
    // Od koutků k bradě.
    float down = around * max(0.8 * smoothstep(0.45, 1.0, years), 0.4 * smoothstep(0.3, 1.0, sour)) * (1.0 - smoothstep(0.1, 0.6, happy));
    ink = max(ink, inkStroke(p, corner + vec2(3.0, -5.0), corner + vec2(4.5, -19.0), 1.6, 0.55, down, pixel));
    // Krátké svislé tahy nad horním rtem.
    float pursed = around * smoothstep(0.6, 1.0, years);
    for (int k = 0; k < 3; k++) {
      float fk = float(k);
      ink = max(ink, inkStroke(p, vec2(6.0 + 4.6 * fk, corner.y + 5.0 - fk), vec2(6.8 + 5.2 * fk, corner.y + 10.5 - 1.5 * fk), 0.0, 0.35, pursed, pixel));
    }
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.08, inked * 0.92 * ink * (1.0 - smoothstep(2.6, 4.5, pixel)));
  }
`;

// Strniště: krátké tahy rozeseté tam, kde malba vousů kryje kůži. paint je barva a krytí vousů z hairPaint.
export const inkStubble = `
  if (inked > 0.0 && stubble > 0.0 && vHead.z > -0.02 && eye.y < 10.0) {
    float grown = smoothstep(0.1, 0.32, paint.a);
    // Souřadnice kolem hlavy a od temene dolů, aby se tahy na čelisti a pod bradou neroztáhly.
    vec2 around = vec2(atan(vHead.x, vHead.z) * 82.0, acos(vHead.y / length(vHead)) * 118.0);
    float dot1 = 0.707 * length(fwidth(around));
    float near = 1.0 - smoothstep(0.9, 1.9, dot1);
    paint.a *= mix(1.0, mix(0.75, 0.38, near), inked); // plocha pod tahy jen lehce tónuje
    if (grown > 0.0 && near > 0.0) {
      const float STEP = 3.1;
      vec2 at = around / STEP, home = floor(at);
      float hairs = 0.0;
      for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
        vec2 cell = home + vec2(float(i), float(j));
        vec2 luck = vec2(skinHash(cell + 3.7), skinHash(cell.yx + 41.3));
        float third = skinHash(cell + 91.1);
        vec2 middle = (cell + 0.15 + 0.7 * luck) * STEP;
        // Rostou dolů a mírně od středu, každý trochu jinak.
        float lean = clamp(middle.x * 0.014, -0.5, 0.5) + 0.7 * (third - 0.5);
        vec2 half_ = normalize(vec2(lean, 1.0)) * (0.55 + 0.75 * luck.y) * (0.6 + 0.4 * stubble);
        float line = skinSegment(around, middle - half_, middle + half_).x;
        float w = 0.2 + 0.12 * third;
        hairs = max(hairs, smoothstep(-0.5 * dot1, 0.5 * dot1, w - line) * min(1.0, w / (0.45 * dot1)) * step(third, 0.92));
      }
      diffuseColor.rgb = mix(diffuseColor.rgb, paint.rgb, paint.a);
      paint = vec4(paint.rgb * 0.12, inked * near * grown * hairs * 0.9);
    }
  }
`;
