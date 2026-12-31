import sys,json,glob,os,numpy as np
import mediapipe as mp
from mediapipe.tasks import python as P
from mediapipe.tasks.python import vision as V
def detector():
    return V.FaceLandmarker.create_from_options(V.FaceLandmarkerOptions(base_options=P.BaseOptions(model_asset_path='model/face_landmarker.task'),num_faces=1,min_face_detection_confidence=.2,min_face_presence_confidence=.2,output_facial_transformation_matrixes=True,output_face_blendshapes=True))
def run(d,path):
    import cv2
    src=cv2.cvtColor(cv2.imread(path),cv2.COLOR_BGR2RGB); H,W=src.shape[:2]; got=[]
    # průměr z několika variant: jednotlivé detekce na kresbě kolísají
    for pad,blur,gamma in [(0,0,1),(200,0,1),(400,0,1),(200,3,1),(200,0,.6),(0,2,.6),(400,3,.6),(600,2,.5)]:
        a=cv2.copyMakeBorder(src,pad,pad,pad,pad,cv2.BORDER_CONSTANT,value=(120,130,125))
        if blur: a=cv2.GaussianBlur(a,(0,0),blur)
        if gamma!=1: a=(255*(a/255.)**gamma).astype(np.uint8)
        q=d.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=np.ascontiguousarray(a)))
        if q.face_landmarks: r=q; got.append([[p.x*a.shape[1]-pad,p.y*a.shape[0]-pad,p.z*a.shape[1]] for p in q.face_landmarks[0]])
    if not got: return None
    return np.median(np.array(got),0).round(2).tolist(), np.array(r.facial_transformation_matrixes[0]).tolist(), {b.category_name:round(b.score,3) for b in r.face_blendshapes[0]}
if __name__=='__main__':
    d=detector(); out={}
    for i in open('ids').read().split():
        for v in ['zepredu']:
            r=run(d,f'src/{i}-{v}.png'); out[f'{i}-{v}']=r
    json.dump(out,open('lm/ref.json','w'))
    json.dump({n:out[f'{i}-zepredu'][0] for n,i in enumerate(open('ids').read().split())},open('lm/front.json','w'))
