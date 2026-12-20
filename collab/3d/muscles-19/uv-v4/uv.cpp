#include <algorithm>
extern "C" void draw(int w,int h,int n,float *p,int *t,float *d,int *ids,float *b){
for(int i=0;i<n;i++,t+=3){
auto a=p+3*t[0],u=p+3*t[1],v=p+3*t[2];float x=u[0]-a[0],y=u[1]-a[1],r=v[0]-a[0],s=v[1]-a[1],det=x*s-y*r;if(det==0)continue;
for(int j=std::max(0,(int)std::min({a[1],u[1],v[1]}));j<h&&j<=std::max({a[1],u[1],v[1]});j++)
for(int k=std::max(0,(int)std::min({a[0],u[0],v[0]}));k<w&&k<=std::max({a[0],u[0],v[0]});k++){
float l=((k-a[0])*s-(j-a[1])*r)/det,m=((j-a[1])*x-(k-a[0])*y)/det;if(l<0||m<0||l+m>1)continue;
float z=a[2]*(1-l-m)+u[2]*l+v[2]*m;int q=j*w+k;if(ids[q]>=0 && ids[q]!=i) d[q]+=1;if(true){ids[q]=i;b[q*3]=1-l-m;b[q*3+1]=l;b[q*3+2]=m;}
}}}
