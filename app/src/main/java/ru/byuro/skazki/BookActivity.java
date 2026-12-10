package ru.byuro.skazki;

import android.app.Activity;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.widget.*;
import org.json.*;
import java.io.*;
import java.util.*;
import java.util.zip.GZIPInputStream;

/** Offline reader. Only the currently open book has its complete graph in memory. */
public final class BookActivity extends Activity {
    private static final int PAPER=0xfffaf6ed, INK=0xff272846, MUTED=0xff686278,
            NIGHT=0xff252b48, GOLD=0xfff7b466, LILAC=0xffeee8f5, CARD=0xfffffcf7;
    private static final int[] SIZES={18,21,24,27};
    private final Map<String,JSONObject> byId=new LinkedHashMap<>();
    private final Map<String,Bitmap> art=new HashMap<>();
    private final LinkedHashMap<String,String> worlds=new LinkedHashMap<>();
    private SharedPreferences prefs;
    private JSONObject library, books, fav, active, saved;
    private JSONArray words, nodes;
    private FrameLayout frame;
    private LinearLayout shell, content, results;
    private ScrollView scroll;
    private String screen="home", origin="home", world="", genre="", search="", tab="Начатые";
    private int limit=18,libraryScroll=0;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        prefs=getSharedPreferences("bookshelf",MODE_PRIVATE);
        try {
            library=new JSONObject(prefs.getString("library","{}"));
        } catch(JSONException e){library=new JSONObject();}
        if(library.optInt("edition",1) < 2){
            library.remove("books");
            library.remove("last");
            library.remove("open");
            put(library,"edition",2);
        }
        books=child(library,"books"); fav=child(library,"fav");
        frame=new FrameLayout(this);frame.setBackgroundColor(PAPER);setContentView(frame);
        if(Build.VERSION.SDK_INT>=35){
            frame.setOnApplyWindowInsetsListener((v,in)->{
                Insets b=in.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout()|WindowInsets.Type.ime());
                v.setPadding(b.left,b.top,b.right,b.bottom);return WindowInsets.CONSUMED;
            });frame.requestApplyInsets();
        }
        try {
            JSONArray index=new JSONArray(readAsset("pages/index.json",false));
            List<JSONObject> all=new ArrayList<>();
            for(int i=0;i<index.length();i++){JSONObject s=index.getJSONObject(i);all.add(s);worlds.put(s.getString("w"),s.getString("world"));}
            Collections.sort(all,(a,b)->Integer.compare(a.optInt("n"),b.optInt("n")));
            for(JSONObject s:all)byId.put(s.optString("id"),s);
            if(library.optBoolean("open")&&byId.containsKey(library.optString("last")))open(library.optString("last"));
            else home(false);
        }catch(Exception e){failure();}
    }
    private String readAsset(String name,boolean gzip) throws IOException {
        try(InputStream raw=getAssets().open(name);InputStream in=gzip?new GZIPInputStream(raw):raw;ByteArrayOutputStream out=new ByteArrayOutputStream()){
            byte[] buf=new byte[8192];int count;
            while((count=in.read(buf))!=-1)out.write(buf,0,count);
            return out.toString("UTF-8");
        }
    }
    private static void put(JSONObject obj,String key,Object value){try{obj.put(key,value);}catch(JSONException e){throw new IllegalArgumentException(e);}}
    private static JSONObject child(JSONObject obj,String key){JSONObject v=obj.optJSONObject(key);if(v==null){v=new JSONObject();put(obj,key,v);}return v;}
    private static JSONArray array(JSONObject obj,String key){JSONArray v=obj.optJSONArray(key);if(v==null){v=new JSONArray();put(obj,key,v);}return v;}
    private void save(){prefs.edit().putString("library",library.toString()).apply();}
    private int dp(float v){return Math.round(getResources().getDisplayMetrics().density*v);}
    private GradientDrawable bg(int color,int radius){GradientDrawable g=new GradientDrawable();g.setColor(color);g.setCornerRadius(dp(radius));return g;}
    private LinearLayout column(){LinearLayout box=new LinearLayout(this);box.setOrientation(LinearLayout.VERTICAL);return box;}
    private LinearLayout row(){LinearLayout box=new LinearLayout(this);box.setGravity(Gravity.CENTER_VERTICAL);return box;}
    private void pad(View v,int x,int y){v.setPadding(dp(x),dp(y),dp(x),dp(y));}
    private void gap(LinearLayout parent,int h){View v=new View(this);parent.addView(v,1,dp(h));}
    private void stretch(LinearLayout parent,View view){parent.addView(view,new LinearLayout.LayoutParams(0,-2,1));}
    private TextView text(String s,int size,int color,boolean bold,boolean serif){
        TextView t=new TextView(this);t.setText(s);t.setTextColor(color);t.setTextSize(size);t.setIncludeFontPadding(false);
        t.setTypeface(serif?Typeface.SERIF:Typeface.DEFAULT,bold?Typeface.BOLD:Typeface.NORMAL);return t;
    }
    private TextView action(String label,int color,int fill,Runnable click){
        TextView t=text(label,15,color,true,false);t.setGravity(Gravity.CENTER);t.setMinHeight(dp(44));pad(t,12,8);t.setBackground(bg(fill,10));
        t.setOnClickListener(v->click.run());t.setFocusable(true);return t;
    }
    private ImageView image(String key){
        Bitmap b=art.get(key);
        if(b==null){try(InputStream in=getAssets().open("img/"+key+".webp")){b=BitmapFactory.decodeStream(in);art.put(key,b);}catch(IOException ignored){}}
        ImageView v=new ImageView(this);v.setImageBitmap(b);v.setScaleType(ImageView.ScaleType.CENTER_CROP);v.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);return v;
    }
    private void reset(String name){
        screen=name;frame.removeAllViews();shell=column();frame.addView(shell,new FrameLayout.LayoutParams(-1,-1));
        LinearLayout head=row();pad(head,12,7);shell.addView(head,-1,-2);
        TextView brand=text("✦  Полуночная полка",20,INK,true,true);brand.setMinHeight(dp(42));brand.setGravity(Gravity.CENTER_VERTICAL);brand.setOnClickListener(v->home(false));brand.setFocusable(true);stretch(head,brand);
        head.addView(action("Моя полка",INK,screen.equals("shelf")?LILAC:PAPER,()->shelf()));
        scroll=new ScrollView(this);scroll.setFillViewport(true);shell.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));content=column();pad(content,14,9);scroll.addView(content);
    }
    private void section(String title){gap(content,16);content.addView(text(title,25,INK,true,true));gap(content,8);}
    private void home(boolean restore){
        reset("home");put(library,"open",false);save();
        String id=library.optString("last");JSONObject progress=books.optJSONObject(id);
        boolean cont=byId.containsKey(id)&&progress!=null&&progress.isNull("post");
        JSONObject f=cont?byId.get(id):byId.get("muni-01");
        FrameLayout hero=new FrameLayout(this);hero.setBackground(bg(NIGHT,16));hero.setClipToOutline(true);content.addView(hero,-1,dp(250));
        ImageView painting=image(f.optString("w"));hero.addView(painting,new FrameLayout.LayoutParams(-1,-1));
        View shade=new View(this);shade.setBackground(new GradientDrawable(GradientDrawable.Orientation.BOTTOM_TOP,new int[]{0xfc202542,0xcb202542,0x15202542}));hero.addView(shade,new FrameLayout.LayoutParams(-1,-1));
        LinearLayout copy=column();pad(copy,16,14);hero.addView(copy,new FrameLayout.LayoutParams(-1,-2,Gravity.BOTTOM));copy.addView(text(cont?"ПРОДОЛЖИТЬ ЧТЕНИЕ":"СКАЗКА С ОБЛОЖКИ",12,GOLD,true,false));gap(copy,4);
        copy.addView(text(f.optString("title"),30,Color.WHITE,true,true));gap(copy,10);
        TextView go=action(cont?"Продолжить  →":"Читать сказку  →",INK,GOLD,()->open(f.optString("id")));copy.addView(go,-2,-2);
        section("Миры сказок");
        HorizontalScrollView hs=new HorizontalScrollView(this);hs.setHorizontalScrollBarEnabled(false);content.addView(hs);LinearLayout belt=row();hs.addView(belt);
        for(Map.Entry<String,String> entry:worlds.entrySet()){
            String k=entry.getKey();LinearLayout card=column();card.setBackground(bg(k.equals(world)?LILAC:CARD,9));card.setClipToOutline(true);
            LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(dp(110),dp(103));lp.setMargins(0,0,dp(7),0);belt.addView(card,lp);card.addView(image(k),-1,dp(66));TextView label=text(entry.getValue(),13,INK,true,false);pad(label,5,4);card.addView(label);
            card.setOnClickListener(v->{world=k.equals(world)?"":k;limit=18;home(false);scroll.post(()->scroll.scrollTo(0,results.getTop()-dp(115)));});card.setFocusable(true);
        }
        section("Все сказки");EditText input=new EditText(this);input.setSingleLine(true);input.setTextSize(16);input.setHint("Найти сказку или героя");input.setText(search);input.setTextColor(INK);input.setHintTextColor(MUTED);pad(input,10,6);input.setBackground(bg(CARD,9));input.setMinHeight(dp(44));content.addView(input,-1,-2);
        // Keep the catalogue still until the reader explicitly taps search.
        shell.setFocusableInTouchMode(true);shell.requestFocus();
        LinearLayout filters=row();content.addView(filters);List<String> genres=Arrays.asList("Все жанры","Приключения","Мистика","Юмор","Страшилки");
        Spinner picker=new Spinner(this);ArrayAdapter<String> adapter=new ArrayAdapter<>(this,android.R.layout.simple_spinner_dropdown_item,genres);picker.setAdapter(adapter);picker.setSelection(Math.max(0,genres.indexOf(genre)));stretch(filters,picker);
        filters.addView(action(world.isEmpty()?"Все миры":"× "+worlds.get(world),INK,PAPER,()->{world="";limit=18;home(false);}));
        results=column();content.addView(results);list();
        picker.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener(){public void onNothingSelected(AdapterView<?> p){}public void onItemSelected(AdapterView<?> p,View v,int pos,long id){String n=pos==0?"":genres.get(pos);if(!n.equals(genre)){genre=n;limit=18;list();}}});
        input.addTextChangedListener(new TextWatcher(){public void beforeTextChanged(CharSequence s,int st,int c,int a){}public void afterTextChanged(Editable e){}public void onTextChanged(CharSequence s,int st,int before,int count){search=s.toString();limit=18;list();}});
        if(restore)scroll.post(()->scroll.scrollTo(0,libraryScroll));
    }
    private String norm(String text){return text.toLowerCase(Locale.ROOT).replace('ё','е');}
    private void list(){
        results.removeAllViews();int count=0;boolean shelf=screen.equals("shelf");
        TextView total=text("",14,MUTED,false,false);pad(total,2,7);results.addView(total);
        for(JSONObject s:byId.values()){
            String id=s.optString("id");JSONObject record=books.optJSONObject(id);
            if(shelf){
                if(tab.equals("Закладки")&&!fav.optBoolean(id))continue;
                if(tab.equals("Начатые")&&(record==null||!record.isNull("post")))continue;
                if(tab.equals("Прочитанные")&&(record==null||array(record,"ends").length()==0))continue;
            }else{
                if(!world.isEmpty()&&!world.equals(s.optString("w"))||!genre.isEmpty()&&!genre.equals(s.optString("genre")))continue;
                if(!norm(s.optString("title")+" "+s.optString("world")+" "+s.optString("hook")).contains(norm(search.trim())))continue;
            }
            if(++count>limit)continue;
            LinearLayout card=row();card.setBackground(bg(CARD,12));pad(card,7,7);results.addView(card,-1,-2);gap(results,6);card.addView(image(s.optString("w")),dp(49),dp(62));
            LinearLayout info=column();pad(info,9,0);info.addView(text(s.optString("genre"),12,MUTED,true,false));info.addView(text(s.optString("title"),18,INK,true,true));info.addView(text(s.optString("world")+(record==null?" · 6 страниц":" · "+(array(record,"path").length()+1)+"/6"),12,MUTED,false,false));stretch(card,info);
            card.setOnClickListener(v->open(id));card.setFocusable(true);
            TextView mark=action(fav.optBoolean(id)?"★":"☆",INK,CARD,()->{toggle(id);list();});mark.setContentDescription(fav.optBoolean(id)?"Убрать из закладок":"В закладки");card.addView(mark);
        }
        total.setText("Сказок: "+count);if(count==0)results.addView(text(shelf?"Здесь пока пусто.":"Попробуй другое слово или выбери все миры.",16,MUTED,false,false));
        if(count>limit)results.addView(action("Показать ещё сказки",INK,LILAC,()->{limit+=24;list();}));
    }
    private void toggle(String id){if(fav.optBoolean(id))fav.remove(id);else put(fav,id,true);save();}
    private void shelf(){
        reset("shelf");put(library,"open",false);save();section("Моя полка");LinearLayout tabs=row();content.addView(tabs);
        for(String t:new String[]{"Начатые","Закладки","Прочитанные"}){TextView b=action(t,INK,t.equals(tab)?LILAC:PAPER,()->{tab=t;limit=18;shelf();});b.setTextSize(13);pad(b,2,6);stretch(tabs,b);}
        results=column();content.addView(results);list();
    }
    private void open(String id){
        try{
            if(!screen.equals("reader")){origin=screen;if(screen.equals("home")&&scroll!=null)libraryScroll=scroll.getScrollY();}
            active=byId.get(id);JSONObject graph=new JSONObject(readAsset("pages/"+id+".gz",true));
            words=graph.getJSONArray("texts");nodes=graph.getJSONArray("nodes");saved=child(books,id);array(saved,"path");array(saved,"ends");
            put(library,"last",id);put(library,"open",true);save();page();
        }catch(Exception e){failure();}
    }
    private void leave(){if(origin.equals("shelf"))shelf();else home(true);}
    private String word(JSONArray node,int at){return words.optString(node.optInt(at));}
    private int endingNumber(JSONArray path){
        int route=path.optInt(0), technique=path.optInt(1), move=path.optInt(4);
        if(path.optInt(2)!=0 && path.optInt(3)!=0) return 6*route+move;
        return 6*route + (move==0 ? 3+technique : (technique+move)%3);
    }
    private void page(){
        reset("reader");String id=active.optString("id");JSONArray steps=array(saved,"path");int n=steps.length(),index=0;
        for(int i=0;i<n;i++)index=index*3+1+steps.optInt(i);
        JSONArray node=nodes.optJSONArray(index);if(node==null){put(saved,"path",new JSONArray());saved.remove("post");save();page();return;}
        int size=SIZES[Math.max(0,Math.min(3,library.optInt("size",1)))];
        LinearLayout tools=row();content.addView(tools);stretch(tools,action("← К сказкам",INK,CARD,this::leave));tools.addView(action("Аа",INK,CARD,()->{put(library,"size",(library.optInt("size",1)+1)%4);save();page();}));TextView star=action(fav.optBoolean(id)?"★":"☆",INK,CARD,()->{toggle(id);page();});star.setContentDescription("Закладка");tools.addView(star);gap(content,10);
        LinearLayout banner=row();banner.setBackground(bg(0xffefe7d9,12));pad(banner,8,8);content.addView(banner,-1,-2);banner.addView(image(active.optString("w")),dp(52),dp(66));
        LinearLayout title=column();pad(title,9,0);title.addView(text(active.optString("world")+" · "+active.optString("genre"),12,MUTED,true,false));title.addView(text(active.optString("title"),21,INK,true,true));stretch(banner,title);
        gap(content,14);content.addView(text("Страница "+(n+1)+" из 6"+(n==5?"   ·   Финал "+(endingNumber(steps)+1)+"   ·   Открыто "+array(saved,"ends").length()+" из 18":""),14,MUTED,true,false));
        gap(content,8);content.addView(text(word(node,0),25,INK,true,true));gap(content,12);
        for(int i=1;i<=3;i++){TextView paragraph=text(word(node,i),size,INK,false,true);paragraph.setLineSpacing(dp(2),1.10f);content.addView(paragraph);gap(content,10);}
        boolean finished=n==5&&!saved.isNull("post");
        if(finished){int post=saved.optInt("post");section("Эпилог");content.addView(text(word(node,4+post),17,INK,true,false));gap(content,8);content.addView(text(word(node,7+post),size,INK,false,true));}
        else {content.addView(text(n==5?"Какой след оставить в сказке?":"Что произойдёт дальше?",19,INK,true,false));for(int i=0;i<3;i++){final int choice=i;gap(content,7);TextView b=action(word(node,4+i)+"   →",INK,LILAC,()->pick(choice));b.setGravity(Gravity.START|Gravity.CENTER_VERTICAL);content.addView(b,-1,-2);}}
        if(n>0){gap(content,12);content.addView(action(finished?"Сменить эпилог":"← К прошлому выбору",INK,CARD,this::previous));}
        if(n==5){gap(content,6);content.addView(action("Читать с начала",INK,GOLD,()->{put(saved,"path",new JSONArray());saved.remove("post");save();page();}));gap(content,6);content.addView(action("В библиотеку",INK,CARD,this::leave));}
        if(finished)scroll.post(()->scroll.fullScroll(View.FOCUS_DOWN));
    }
    private void pick(int choice){
        JSONArray path=array(saved,"path");if(path.length()==5)put(saved,"post",choice);else{
            path.put(choice);if(path.length()==5){int ending=endingNumber(path);JSONArray ends=array(saved,"ends");boolean seen=false;for(int i=0;i<ends.length();i++)seen|=ends.optInt(i)==ending;if(!seen)ends.put(ending);}
        }save();page();
    }
    private void previous(){JSONArray path=array(saved,"path");if(!saved.isNull("post"))saved.remove("post");else if(path.length()>0)path.remove(path.length()-1);else{leave();return;}save();page();scroll.post(()->scroll.fullScroll(View.FOCUS_DOWN));}
    private void failure(){frame.removeAllViews();frame.addView(text("Не удалось открыть встроенную книгу.",19,INK,false,false));}
    @Override public void onBackPressed(){if(screen.equals("reader"))previous();else if(screen.equals("shelf"))home(true);else super.onBackPressed();}
}
