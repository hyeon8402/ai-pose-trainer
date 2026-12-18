import sys, json, cv2, mediapipe as mp
from mediapipe.tasks.python import vision, BaseOptions
src, out = sys.argv[1], sys.argv[2]
opts = vision.PoseLandmarkerOptions(base_options=BaseOptions(model_asset_path=sys.argv[3]), running_mode=vision.RunningMode.VIDEO)
m = vision.PoseLandmarker.create_from_options(opts)
cap = cv2.VideoCapture(src); fps = cap.get(cv2.CAP_PROP_FPS) or 30
frames=[]; i=0
while True:
    ok,f=cap.read()
    if not ok: break
    t=i/fps; i+=1
    r=m.detect_for_video(mp.Image(image_format=mp.ImageFormat.SRGB,data=cv2.cvtColor(f,cv2.COLOR_BGR2RGB)), int(t*1000))
    if r.pose_landmarks:
        L=r.pose_landmarks[0]; W=r.pose_world_landmarks[0]
        frames.append({"t":round(t,4),"l":[[round(p.x,5),round(p.y,5),round(p.z,4),round(p.visibility,3)] for p in L],"w":[[round(p.x,4),round(p.y,4),round(p.z,4)] for p in W]})
    else: frames.append({"t":round(t,4)})
json.dump(frames,open(out,'w'))
print(out,len(frames),fps)
