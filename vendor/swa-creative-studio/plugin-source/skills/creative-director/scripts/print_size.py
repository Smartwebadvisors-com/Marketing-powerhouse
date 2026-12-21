import argparse, math

def target(width, height, ppi):
    if min(width,height,ppi)<=0: raise ValueError('positive dimensions and PPI required')
    return math.ceil(width*ppi), math.ceil(height*ppi)

def effective(px,py,w,h):
    if min(px,py,w,h)<=0: raise ValueError('positive dimensions required')
    return min(px/w,py/h)

if __name__=='__main__':
    p=argparse.ArgumentParser(); p.add_argument('width',type=float); p.add_argument('height',type=float); p.add_argument('--ppi',type=float,default=300); a=p.parse_args(); print(*target(a.width,a.height,a.ppi))
