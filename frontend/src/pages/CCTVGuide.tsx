import './CCTVGuide.css'

const cameraSoftware = [
  ['CP Plus', 'KVMS Pro / मॉडल के अनुसार'],
  ['Hikvision', 'iVMS-4200'],
  ['Dahua', 'SmartPSS Lite'],
  ['Prama', 'मॉडल के अनुसार'],
  ['Matrix', 'SATATYA Client'],
  ['Uniview', 'EZStation'],
  ['Axis', 'AXIS Camera Station'],
  ['Bosch', 'BVMS'],
  ['Hanwha Vision', 'Wisenet Viewer'],
  ['Honeywell', 'मॉडल के अनुसार'],
  ['Godrej', 'मॉडल के अनुसार'],
  ['Sparsh', 'मॉडल के अनुसार'],
  ['Secureye', 'मॉडल के अनुसार'],
  ['Qubo', 'Qubo Web/App की उपलब्धता के अनुसार'],
  ['Hi-Focus', 'मॉडल के अनुसार'],
]

const recorderMenu = [
  ['Camera', 'कैमरा और चैनल सेटअप'],
  ['Network', 'IP, gateway और network स्थिति'],
  ['Storage', 'HDD और उपलब्ध जगह'],
  ['Record', 'Recording schedule और mode'],
  ['Playback', 'पुरानी recording खोजना और चलाना'],
  ['Display', 'Monitor और video display'],
  ['Alarm', 'Alarm और event विकल्प'],
  ['System', 'समय, भाषा और system जानकारी'],
  ['User', 'अधिकृत users और permissions'],
  ['Maintenance', 'Update, logs और diagnosis'],
]

const commonIssues = [
  ['Camera नहीं चल रहा', 'Power supply, cable और camera indicator देखें।'],
  ['No Video', 'Video input, connector और चुना हुआ channel जाँचें।'],
  ['Camera Offline', 'Network link, IP settings और credentials जाँचें।'],
  ['NVR Offline', 'LAN cable, router और NVR network status देखें।'],
  ['Login असफल', 'अधिकृत username/password और account status जाँचें।'],
  ['HDD Error', 'Storage menu में disk health और status देखें।'],
  ['Recording नहीं हो रही', 'Schedule, channel recording और storage खाली जगह जाँचें।'],
  ['Playback नहीं मिल रहा', 'सही camera, date, time और recording अवधि चुनें।'],
  ['Night vision नहीं', 'IR mode, lens obstruction और power की जाँच करें।'],
  ['Video धुंधला है', 'Lens साफ करें और focus तथा resolution जाँचें।'],
  ['IP conflict', 'Network में duplicate IP हटाएँ; सही subnet चुनें।'],
  ['QR code scan नहीं होता', 'Screen brightness बढ़ाएँ और स्पष्ट, पूरा QR scan करें।'],
  ['P2P Offline', 'Internet connection और device की cloud/P2P स्थिति देखें।'],
  ['Mobile पर video नहीं', 'Official app, account permission और mobile network जाँचें।'],
  ['Date/time गलत है', 'Time zone, clock और NTP configuration जाँचें।'],
]

const technicalTerms = [
  ['FPS', 'एक सेकंड में दिखाए गए video frames की संख्या।'],
  ['MP', 'Megapixel; image resolution का एक माप।'],
  ['IR', 'Infrared; कम रोशनी या रात में देखने की तकनीक।'],
  ['WDR', 'तेज और कम रोशनी वाले हिस्सों को संतुलित करने की सुविधा।'],
  ['BLC', 'पीछे से तेज रोशनी आने पर subject को स्पष्ट करने की सुविधा।'],
  ['H.264 / H.265', 'Video compression formats; H.265 आम तौर पर कम storage में video रखता है।'],
  ['ONVIF', 'अलग निर्माताओं के compatible devices के बीच interoperability standard।'],
  ['RTSP', 'Network पर live video stream करने का protocol।'],
  ['PoE', 'एक Ethernet cable से data और power देने की व्यवस्था।'],
  ['PTZ', 'Pan, Tilt और Zoom को remotely नियंत्रित करने की क्षमता।'],
  ['NTP', 'Network से device का समय synchronize करने की service।'],
]

const officialSites = [
  ['Hikvision', 'https://www.hikvision.com/'],
  ['Dahua', 'https://www.dahuasecurity.com/'],
  ['CP Plus', 'https://www.cpplusworld.com/'],
  ['Uniview', 'https://www.uniview.com/'],
  ['Axis', 'https://www.axis.com/'],
  ['Hanwha Vision', 'https://www.hanwhavision.com/'],
]

const furtherReading = [
  ['NVR setup overview', 'https://tcttcamera.com/tin-tuc/huong-dan-thiet-lap-co-ban-va-nang-cao-tren-dau-ghi-hinh-nvr-hd-tvi-hikvision.html'],
  ['Connecting a Dahua camera to a Hikvision NVR', 'https://www.vikylin.com/how-to-connect-dahua-camera-to-hikvision-nvr/'],
  ['CCTV footage export overview', 'https://www.canberrasecurity.net.au/cctvfootageexport.html'],
]

function CCTVGuide() {
  return (
    <main className="cctv-guide-page">
      <header className="guide-header">
        <div>
          <span className="guide-eyebrow">LEARNING &amp; FIELD REFERENCE</span>
          <h1>CCTV Setup Guide</h1>
          <p>
            DVR, NVR, IP camera, recording और secure remote viewing के लिए
            हिंदी में step-by-step reference.
          </p>
        </div>
        <a className="guide-top-link" href="#brand-software">शुरू करें ↓</a>
      </header>

      <nav className="guide-contents" aria-label="गाइड के भाग">
        <a href="#brand-software">Brand software</a>
        <a href="#find-ip">IP address</a>
        <a href="#nvr-login">NVR login</a>
        <a href="#recording">Recording और playback</a>
        <a href="#remote-viewing">Remote viewing</a>
        <a href="#troubleshooting">Troubleshooting</a>
        <a href="#installation">Installation</a>
        <a href="#security">Security</a>
      </nav>

      <section className="guide-section" id="brand-software">
        <div className="guide-section-heading">
          <span>भाग 6</span>
          <h2>Camera brand और computer software</h2>
        </div>
        <p className="guide-intro">
          ये आम तौर पर उपयोग होने वाले client software के उदाहरण हैं। सही
          software, license और features camera/NVR model तथा region के अनुसार
          बदल सकते हैं; install करने से पहले निर्माता की official site पर
          compatibility जाँचें।
        </p>
        <div className="guide-table-wrap">
          <table className="guide-table">
            <thead><tr><th>Brand</th><th>Computer software / client</th></tr></thead>
            <tbody>
              {cameraSoftware.map(([brand, software]) => (
                <tr key={brand}><td>{brand}</td><td>{software}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <h3>Official software खोजने के लिए</h3>
        <div className="guide-link-list">
          {officialSites.map(([name, url]) => (
            <a key={name} href={url} target="_blank" rel="noreferrer">
              {name}<span aria-hidden="true"> ↗</span>
            </a>
          ))}
        </div>
      </section>

      <section className="guide-section" id="find-ip">
        <div className="guide-section-heading">
          <span>16</span>
          <h2>DVR/NVR का IP address कैसे देखें?</h2>
        </div>
        <ol className="guide-steps">
          <li>DVR/NVR के monitor पर Main Menu खोलें।</li>
          <li><strong>Settings</strong> या <strong>Configuration</strong> में जाएँ।</li>
          <li><strong>Network</strong> खोलकर <strong>TCP/IP</strong> चुनें।</li>
          <li>Screen पर IP Address, Subnet Mask, Gateway और DNS नोट करें।</li>
        </ol>
        <div className="guide-table-wrap">
          <table className="guide-table guide-example-table">
            <thead><tr><th>Setting</th><th>उदाहरण (सिर्फ समझने के लिए)</th></tr></thead>
            <tbody>
              <tr><td>IP Address</td><td><code>192.168.1.100</code></td></tr>
              <tr><td>Subnet Mask</td><td><code>255.255.255.0</code></td></tr>
              <tr><td>Gateway</td><td><code>192.168.1.1</code></td></tr>
              <tr><td>DNS</td><td><code>8.8.8.8</code></td></tr>
            </tbody>
          </table>
        </div>
        <p className="guide-callout">
          ये केवल उदाहरण हैं। अपने router/network की वास्तविक settings लें;
          किसी दूसरे network की IP values सीधे copy न करें।
        </p>
      </section>

      <section className="guide-section" id="nvr-login">
        <div className="guide-section-heading">
          <span>भाग 7 · 17</span>
          <h2>Monitor से DVR/NVR में login</h2>
        </div>
        <ol className="guide-steps">
          <li>DVR/NVR को monitor और mouse से जोड़ें।</li>
          <li>Screen पर Main Menu खोलें और अपना अधिकृत user चुनें।</li>
          <li>Password डालकर login करें, फिर System Settings खोलें।</li>
        </ol>
        <h3>Main Menu के सामान्य options</h3>
        <div className="guide-table-wrap">
          <table className="guide-table">
            <thead><tr><th>Option</th><th>काम</th></tr></thead>
            <tbody>
              {recorderMenu.map(([option, purpose]) => (
                <tr key={option}><td>{option}</td><td>{purpose}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <h3>Camera को NVR में जोड़ना</h3>
        <ol className="guide-steps">
          <li>Camera Management में जाकर Device Search खोलें।</li>
          <li>सूची में केवल अपने network के अधिकृत cameras देखें।</li>
          <li>Camera का IP, network status और compatibility जाँचें।</li>
          <li>सही device चुनें, आवश्यक credentials भरें और Add करें।</li>
          <li>Online status आने पर Live View चलाकर पुष्टि करें।</li>
        </ol>
        <p className="guide-callout">
          Offline होने पर IP/subnet, cable या Wi-Fi connection, power, protocol
          compatibility और credentials जाँचें। अलग brand के devices में
          compatibility तथा उपलब्ध features अलग हो सकते हैं।
        </p>
      </section>

      <section className="guide-section" id="recording">
        <div className="guide-section-heading">
          <span>भाग 8 · 20–22</span>
          <h2>Recording, playback और HDD</h2>
        </div>
        <p className="guide-intro">
          Recording वह video है जिसे DVR/NVR या supported storage में सुरक्षित
          किया जाता है। Device के अनुसार ये modes मिल सकते हैं:
        </p>
        <div className="guide-chip-list">
          <span>Continuous</span><span>Motion detection</span>
          <span>Scheduled</span><span>Alarm</span><span>Event</span>
        </div>
        <h3>Playback देखने के सामान्य चरण</h3>
        <ol className="guide-steps">
          <li>Main Menu में Playback खोलें और camera चुनें।</li>
          <li>Date तथा समय चुनकर Search करें।</li>
          <li>Timeline से video चलाएँ; जरूरत हो तो अधिकृत Export option इस्तेमाल करें।</li>
        </ol>
        <h3>HDD और storage में क्या जाँचें</h3>
        <ul className="guide-checklist">
          <li>HDD health और device द्वारा दिखाया गया status</li>
          <li>Total capacity तथा available storage</li>
          <li>Recording वास्तव में save हो रही है या नहीं</li>
          <li>Overwrite setting और retention अवधि</li>
        </ul>
        <p className="guide-callout">
          CCTV के लिए निर्माता द्वारा समर्थित surveillance-rated HDD चुनें।
          Disk initialize/format करने से पुराना footage मिट सकता है—पहले
          जरूरी recording का backup लें।
        </p>
      </section>

      <section className="guide-section" id="remote-viewing">
        <div className="guide-section-heading">
          <span>भाग 9 · 23</span>
          <h2>P2P और remote viewing</h2>
        </div>
        <p className="guide-intro">
          Compatible recorder में P2P/cloud service और निर्माता की official
          mobile app से remote viewing उपलब्ध हो सकती है। Menu और नाम model के
          अनुसार बदलते हैं।
        </p>
        <ol className="guide-steps">
          <li>DVR/NVR को network और internet से जोड़ें।</li>
          <li>Network status तथा P2P/Cloud status देखें।</li>
          <li>यदि feature उपलब्ध है तो settings में enable कर Online status की पुष्टि करें।</li>
          <li>निर्माता की official app में device जोड़ें और अधिकृत credentials से login करें।</li>
          <li>Live View चलाकर connection जाँचें।</li>
        </ol>
        <p className="guide-callout guide-warning">
          P2P, Cloud, Platform Access और InstaOn अलग-अलग vendors के नाम हैं।
          Unnecessary port forwarding न करें। QR code, verification code या
          password किसी अनजान व्यक्ति को न भेजें; remote viewing को केवल
          भरोसेमंद users तक सीमित रखें।
        </p>
      </section>

      <section className="guide-section" id="troubleshooting">
        <div className="guide-section-heading">
          <span>भाग 10 · 24–25</span>
          <h2>सामान्य समस्याएँ और technical शब्द</h2>
        </div>
        <div className="guide-table-wrap">
          <table className="guide-table">
            <thead><tr><th>समस्या</th><th>पहले क्या जाँचें</th></tr></thead>
            <tbody>
              {commonIssues.map(([issue, check]) => (
                <tr key={issue}><td>{issue}</td><td>{check}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <h3>महत्वपूर्ण technical शब्द</h3>
        <div className="guide-table-wrap">
          <table className="guide-table">
            <thead><tr><th>शब्द</th><th>मतलब</th></tr></thead>
            <tbody>
              {technicalTerms.map(([term, meaning]) => (
                <tr key={term}><td>{term}</td><td>{meaning}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="guide-section" id="installation">
        <div className="guide-section-heading">
          <span>भाग 11 · 26–27</span>
          <h2>Installation सीखना और maintenance</h2>
        </div>
        <h3>Installation में अभ्यास करें</h3>
        <ul className="guide-checklist">
          <li>Camera location और field of view चुनना</li>
          <li>Cable, connectors और network connection जाँचना</li>
          <li>DVR/NVR configure करना और camera जोड़ना</li>
          <li>HDD, recording schedule और playback जाँचना</li>
          <li>Night vision तथा mobile viewing test करना</li>
          <li>अधिकृत user को सुरक्षित login और संचालन समझाना</li>
        </ul>
        <h3>नियमित maintenance checklist</h3>
        <ul className="guide-checklist guide-checklist-columns">
          <li>Lens साफ और image स्पष्ट है</li>
          <li>Camera online है और recording हो रही है</li>
          <li>HDD health तथा जगह ठीक है</li>
          <li>Date, time और time zone सही हैं</li>
          <li>Night vision और network काम कर रहे हैं</li>
          <li>Mobile access अधिकृत users तक सीमित है</li>
          <li>Firmware update केवल official source से है</li>
        </ul>
        <p className="guide-callout guide-warning">
          Electrical wiring और ऊँचाई पर installation प्रशिक्षित व्यक्ति की
          देखरेख में करें। बिजली चालू रहते हुए wiring न बदलें।
        </p>
      </section>

      <section className="guide-section" id="security">
        <div className="guide-section-heading">
          <span>भाग 12 · 28</span>
          <h2>Password और user security</h2>
        </div>
        <ol className="guide-steps">
          <li>Default password बदलकर मजबूत और हर device के लिए अलग password रखें।</li>
          <li>Admin access केवल जरूरी, अधिकृत लोगों को दें।</li>
          <li>Technician या viewer के लिए सीमित permissions वाला अलग user बनाएँ।</li>
          <li>जहाँ उपलब्ध हो, multi-factor/OTP सुरक्षा चालू करें।</li>
          <li>QR code, password और verification code निजी रखें।</li>
          <li>Firmware और client software केवल manufacturer की official website से लें।</li>
        </ol>
      </section>

      <footer className="guide-sources">
        <h2>आगे पढ़ें</h2>
        <p>ये सामान्य reference हैं; अपने device के लिए उसके निर्माता की guide को प्राथमिकता दें।</p>
        <div className="guide-link-list">
          {furtherReading.map(([name, url]) => (
            <a key={name} href={url} target="_blank" rel="noreferrer">
              {name}<span aria-hidden="true"> ↗</span>
            </a>
          ))}
        </div>
      </footer>
    </main>
  )
}

export default CCTVGuide
