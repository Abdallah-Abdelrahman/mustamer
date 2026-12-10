Pod::Spec.new do |s|
  s.name           = 'ActionQueue'
  s.version        = '1.0.0'
  s.summary        = 'Records notification button taps while Mustamer is closed'
  s.author         = ''
  s.homepage       = 'https://github.com/Abdallah-Abdelrahman/mustamer'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true
  s.swift_version  = '5.9'

  s.dependency 'ExpoModulesCore'
  s.dependency 'ExpoNotifications'

  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files = "**/*.swift"
end
